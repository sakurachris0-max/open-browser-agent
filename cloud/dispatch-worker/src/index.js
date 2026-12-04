const OWNER = "sakurachris0-max";
const REPO = "open-browser-agent";
const WORKFLOW = "cloud-browser-agent.yml";
const DEFAULT_ORIGIN = "https://sakurachris0-max.github.io";
const CALLBACK_URL = "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback";
const STATE_COOKIE = "oba_oauth_state";
const API_VERSION = "2022-11-28";
const SESSION_TTL_SECONDS = 600;
const MAX_TASK_BYTES = 9000;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}
function json(data, status = 200, origin = DEFAULT_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(origin) }
  });
}
function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function oauthStateKey(secret) {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters.");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function createOAuthState(secret) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    v: 1,
    iat: Math.floor(Date.now() / 1000),
    nonce: base64url(crypto.getRandomValues(new Uint8Array(24)))
  })));
  const key = await oauthStateKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}
export async function verifyOAuthState(state, secret) {
  try {
    const [payload, signature, extra] = String(state || "").split(".");
    if (!payload || !signature || extra) return false;
    const key = await oauthStateKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64url(signature), new TextEncoder().encode(payload));
    if (!valid) return false;
    const data = JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
    const now = Math.floor(Date.now() / 1000);
    return data?.v === 1 && Number.isInteger(data.iat) && data.iat <= now + 60 &&
      data.iat >= now - SESSION_TTL_SECONDS && typeof data.nonce === "string" && data.nonce.length >= 32;
  } catch {
    return false;
  }
}
async function sessionKey(secret) {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptSession(payload, secret) {
  const key = await sessionKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return base64url(iv) + "." + base64url(new Uint8Array(ciphertext));
}
export async function decryptSession(token, secret) {
  const [ivPart, dataPart, extra] = String(token || "").split(".");
  if (!ivPart || !dataPart || extra) throw new Error("Invalid session token.");
  const key = await sessionKey(secret);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64url(ivPart) }, key, fromBase64url(dataPart));
  const payload = JSON.parse(new TextDecoder().decode(plaintext));
  if (!payload || payload.login !== OWNER || typeof payload.accessToken !== "string" || !Number.isFinite(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new Error("Session expired or invalid.");
  }
  return payload;
}
function exactKeys(object, keys, required = ["action"]) {
  return object && typeof object === "object" && !Array.isArray(object) &&
    Object.keys(object).every((key) => keys.includes(key)) &&
    required.every((key) => key in object);
}
export function validateTaskJson(raw) {
  if (typeof raw !== "string" || !raw.trim() || new TextEncoder().encode(raw).length > MAX_TASK_BYTES) throw new Error("task_json must be non-empty and no larger than 9,000 bytes.");
  let task;
  try { task = JSON.parse(raw); } catch { throw new Error("task_json is not valid JSON."); }
  if (!exactKeys(task, ["startUrl", "steps"], ["startUrl", "steps"]) || typeof task.startUrl !== "string" || !Array.isArray(task.steps) || task.steps.length < 1 || task.steps.length > 12) throw new Error("Task must contain only startUrl and 1–12 supported steps.");
  const url = new URL(task.startUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048) throw new Error("startUrl must be an HTTP(S) URL without embedded credentials.");
  const checkString = (value, max) => typeof value === "string" && value.length >= 1 && value.length <= max;
  for (const step of task.steps) {
    if (!step || typeof step !== "object" || Array.isArray(step) || typeof step.action !== "string") throw new Error("Invalid task step.");
    switch (step.action) {
      case "navigate":
        if (!exactKeys(step, ["action", "url"]) || !checkString(step.url, 2048)) throw new Error("Invalid navigate step.");
        { const target = new URL(step.url); if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) throw new Error("navigate URL must use HTTP(S) without credentials."); }
        break;
      case "wait":
        if (!exactKeys(step, ["action", "selector", "timeoutMs"]) || !checkString(step.selector, 1000) || (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs < 100 || step.timeoutMs > 30000))) throw new Error("Invalid wait step.");
        break;
      case "extract_text":
        if (!exactKeys(step, ["action", "selector", "maxChars"]) || !checkString(step.selector, 1000) || (step.maxChars !== undefined && (!Number.isInteger(step.maxChars) || step.maxChars < 100 || step.maxChars > 8000))) throw new Error("Invalid extract_text step.");
        break;
      case "extract_links":
        if (!exactKeys(step, ["action", "selector", "limit"]) || (step.selector !== undefined && !checkString(step.selector, 1000)) || (step.limit !== undefined && (!Number.isInteger(step.limit) || step.limit < 1 || step.limit > 50))) throw new Error("Invalid extract_links step.");
        break;
      case "extract_metadata":
      case "screenshot":
        if (Object.keys(step).length !== 1) throw new Error("Invalid " + step.action + " step.");
        break;
      default:
        throw new Error("Unsupported action. Only read-only browser actions are accepted.");
    }
  }
  return task;
}
function allowedOrigin(env) { return env.ALLOWED_ORIGIN || DEFAULT_ORIGIN; }
function githubHeaders(token) {
  return { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + token, "X-GitHub-Api-Version": API_VERSION, "Content-Type": "application/json" };
}
function readCookie(request, name) {
  const prefix = name + "=";
  return (request.headers.get("Cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length) || "";
}
function stateCookie(value, maxAge = SESSION_TTL_SECONDS) {
  return STATE_COOKIE + "=" + value + "; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=" + maxAge;
}
function clearStateCookie() {
  return stateCookie("", 0);
}
async function githubUser(token) {
  const response = await fetch("https://api.github.com/user", { headers: githubHeaders(token) });
  if (!response.ok) throw new Error("GitHub session could not be verified.");
  const user = await response.json();
  if (user.login !== OWNER) throw new Error("This GitHub account is not authorized for this dashboard.");
  return user;
}
async function login(request, env) {
  if (!env.GITHUB_APP_CLIENT_ID || !env.GITHUB_APP_CLIENT_SECRET || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return new Response("GitHub App credentials or session security configuration are not configured.", { status: 503 });
  }
  const state = await createOAuthState(env.SESSION_SECRET);
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", env.GITHUB_APP_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", CALLBACK_URL);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("login", OWNER);
  authorize.searchParams.set("allow_signup", "false");
  return new Response(null, {
    status: 302,
    headers: { "Location": authorize.toString(), "Cache-Control": "no-store", "Set-Cookie": stateCookie(state), "Referrer-Policy": "no-referrer" }
  });
}
async function callback(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") || "";
  const cookieState = readCookie(request, STATE_COOKIE);
  const clearCookie = clearStateCookie();
  if (!cookieState || cookieState !== state || !(await verifyOAuthState(state, env.SESSION_SECRET))) {
    return new Response("OAuth state check failed or expired. Please start login again.", {
      status: 400,
      headers: { "Set-Cookie": clearCookie, "Cache-Control": "no-store" }
    });
  }
  const code = url.searchParams.get("code");
  if (!code) return new Response("GitHub authorization was cancelled or did not return a code.", {
    status: 400,
    headers: { "Set-Cookie": clearCookie, "Cache-Control": "no-store" }
  });
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_APP_CLIENT_ID, client_secret: env.GITHUB_APP_CLIENT_SECRET, code, redirect_uri: CALLBACK_URL })
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData.access_token) return new Response("GitHub authorization failed. Check the GitHub App callback URL and credentials.", {
    status: 502,
    headers: { "Set-Cookie": clearCookie, "Cache-Control": "no-store" }
  });
  try {
    await githubUser(tokenData.access_token);
    const now = Math.floor(Date.now() / 1000);
    const session = await encryptSession({ accessToken: tokenData.access_token, login: OWNER, exp: now + SESSION_TTL_SECONDS }, env.SESSION_SECRET);
    const destination = new URL(env.FRONTEND_URL || "https://sakurachris0-max.github.io/open-browser-agent/");
    destination.hash = new URLSearchParams({ session }).toString();
    return new Response(null, { status: 302, headers: { "Location": destination.toString(), "Cache-Control": "no-store", "Set-Cookie": clearCookie, "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    return new Response(error instanceof Error ? error.message : "GitHub account verification failed.", {
      status: 403,
      headers: { "Set-Cookie": clearCookie, "Cache-Control": "no-store" }
    });
  }
}
async function dispatch(request, env, origin) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer (.+)$/);
  if (!match) return json({ error: "Sign in with GitHub before dispatching a task." }, 401, origin);
  let session;
  try {
    session = await decryptSession(match[1], env.SESSION_SECRET);
    await githubUser(session.accessToken);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Session verification failed." }, 401, origin);
  }
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > 11000) return json({ error: "Request body is too large." }, 413, origin);
  let body;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "Request body must be valid JSON." }, 400, origin); }
  if (!body || Object.keys(body).some((key) => key !== "task_json") || typeof body.task_json !== "string") return json({ error: "Expected only a task_json string." }, 400, origin);
  let task;
  try { task = validateTaskJson(body.task_json); } catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid task." }, 400, origin); }
  const endpoint = "https://api.github.com/repos/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW + "/dispatches";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: githubHeaders(session.accessToken),
    body: JSON.stringify({ ref: "main", inputs: { target_url: task.startUrl, task_json: body.task_json } })
  });
  if (!response.ok) {
    const details = await response.text();
    return json({ error: "GitHub rejected the workflow dispatch (HTTP " + response.status + "). " + details.slice(0, 500) }, 502, origin);
  }
  return json({
    ok: true,
    message: "GitHub accepted the browser task.",
    workflowUrl: "https://github.com/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW,
    runsUrl: "https://github.com/" + OWNER + "/" + REPO + "/actions"
  }, 200, origin);
}

async function listRuns(request, env, origin) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer (.+)$/);
  if (!match) return json({ error: "Sign in with GitHub before viewing cloud runs." }, 401, origin);
  let session;
  try {
    session = await decryptSession(match[1], env.SESSION_SECRET);
    await githubUser(session.accessToken);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Session verification failed." }, 401, origin);
  }
  const endpoint = "https://api.github.com/repos/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW + "/runs?per_page=10";
  const response = await fetch(endpoint, { headers: githubHeaders(session.accessToken) });
  if (!response.ok) {
    const details = await response.text();
    return json({ error: "GitHub rejected the workflow run lookup (HTTP " + response.status + "). " + details.slice(0, 400) }, 502, origin);
  }
  const data = await response.json();
  const runs = (Array.isArray(data.workflow_runs) ? data.workflow_runs : []).slice(0, 10).flatMap((run) => {
    const id = Number(run.id);
    const runNumber = Number(run.run_number);
    const url = String(run.html_url || "");
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(runNumber) ||
        !/^https:\/\/github\.com\/sakurachris0-max\/open-browser-agent\/actions\/runs\/\d+$/.test(url)) return [];
    return [{
      id,
      run_number: runNumber,
      status: String(run.status || "unknown"),
      conclusion: typeof run.conclusion === "string" ? run.conclusion : null,
      html_url: url,
      created_at: String(run.created_at || "")
    }];
  });
  return json({ runs }, 200, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const expectedOrigin = allowedOrigin(env);
    if ((url.pathname === "/api/dispatch" || url.pathname === "/api/runs") && origin !== expectedOrigin) return json({ error: "Origin not allowed." }, 403, expectedOrigin);
    if (url.pathname === "/api/health" && origin && origin !== expectedOrigin) return json({ error: "Origin not allowed." }, 403, expectedOrigin);
    if (request.method === "OPTIONS" && (url.pathname === "/api/dispatch" || url.pathname === "/api/runs")) {
      if (origin !== expectedOrigin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(expectedOrigin) });
    }
    if (url.pathname === "/auth/login" && request.method === "GET") return login(request, env);
    if (url.pathname === "/auth/callback" && request.method === "GET") return callback(request, env);
    if (url.pathname === "/api/health" && request.method === "GET") {
      const ready = Boolean(
        env.GITHUB_APP_CLIENT_ID &&
        env.GITHUB_APP_CLIENT_SECRET &&
        typeof env.SESSION_SECRET === "string" &&
        env.SESSION_SECRET.length >= 32
      );
      return json({ ok: ready, ready, service: "open-browser-agent-dispatch" }, ready ? 200 : 503, expectedOrigin);
    }
    if (url.pathname === "/api/runs" && request.method === "GET") {
      if (origin !== expectedOrigin) return json({ error: "Origin not allowed." }, 403, expectedOrigin);
      return listRuns(request, env, expectedOrigin);
    }
    if (url.pathname === "/api/dispatch" && request.method === "POST") {
      if (origin !== expectedOrigin) return json({ error: "Origin not allowed." }, 403, expectedOrigin);
      if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) return json({ error: "Content-Type must be application/json." }, 415, expectedOrigin);
      return dispatch(request, env, expectedOrigin);
    }
    return new Response("Not found", { status: 404 });
  }
};
