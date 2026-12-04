import test from "node:test";
import assert from "node:assert/strict";
import worker, { encryptSession, decryptSession, validateTaskJson, verifyOAuthState } from "../src/index.js";

const goodTask = JSON.stringify({
  startUrl: "https://example.com",
  steps: [
    { action: "extract_text", selector: "body", maxChars: 3000 },
    { action: "extract_links", limit: 10 },
    { action: "screenshot" }
  ]
});

test("accepts a supported read-only task", () => {
  const task = validateTaskJson(goodTask);
  assert.equal(task.startUrl, "https://example.com");
  assert.equal(task.steps.length, 3);
});
test("rejects malformed JSON and oversized payloads", () => {
  assert.throws(() => validateTaskJson("{bad"), /valid JSON/);
  assert.throws(() => validateTaskJson(" ".repeat(9001)), /9,000 bytes/);
});
test("rejects unsafe URL schemes and embedded credentials", () => {
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "javascript:alert(1)", steps: [{ action: "screenshot" }] })));
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://user:pass@example.com", steps: [{ action: "screenshot" }] })));
});
test("rejects unknown actions, fields and excessive steps", () => {
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [{ action: "click", selector: "#buy" }] })), /Unsupported action/);
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", extra: true, steps: [{ action: "screenshot" }] })));
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: Array(13).fill({ action: "screenshot" }) })));
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [{ action: "screenshot", extra: true }] })));
});
test("validates optional action fields and bounds", () => {
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [{ action: "wait", selector: "body", timeoutMs: 50000 }] })));
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [{ action: "extract_text", selector: "body", maxChars: 9000 }] })));
  assert.throws(() => validateTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [{ action: "extract_links", limit: 100 }] })));
});
test("encrypts and decrypts short-lived owner session", async () => {
  const secret = "a-long-random-session-secret-for-tests";
  const token = await encryptSession({ accessToken: "ghu_test", login: "sakurachris0-max", exp: Math.floor(Date.now() / 1000) + 60 }, secret);
  const session = await decryptSession(token, secret);
  assert.equal(session.accessToken, "ghu_test");
  assert.equal(session.login, "sakurachris0-max");
  await assert.rejects(() => decryptSession(token, "a-different-secret-for-tests-000000"));
});
test("rejects expired and non-owner sessions", async () => {
  const secret = "a-long-random-session-secret-for-tests";
  const expired = await encryptSession({ accessToken: "ghu_test", login: "sakurachris0-max", exp: 1 }, secret);
  await assert.rejects(() => decryptSession(expired, secret), /expired or invalid/);
  const wrongUser = await encryptSession({ accessToken: "ghu_test", login: "someone-else", exp: Math.floor(Date.now() / 1000) + 60 }, secret);
  await assert.rejects(() => decryptSession(wrongUser, secret), /expired or invalid/);
});

const origin = "https://sakurachris0-max.github.io";
const env = {
  ALLOWED_ORIGIN: origin,
  GITHUB_APP_CLIENT_ID: "test-client-id",
  GITHUB_APP_CLIENT_SECRET: "test-client-secret",
  SESSION_SECRET: "a-long-random-session-secret-for-tests"
};
const unconfiguredEnv = { ALLOWED_ORIGIN: origin };

test("Worker health endpoint exposes only non-sensitive service status", async () => {
  const response = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/health", { headers: { Origin: origin } }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.deepEqual(await response.json(), { ok: true, ready: true, service: "open-browser-agent-dispatch" });
  const direct = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/health"), env);
  assert.equal(direct.status, 200);
});

test("Worker health endpoint reports bootstrap mode until all dispatch secrets exist", async () => {
  const response = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/health", {
    headers: { Origin: origin }
  }), unconfiguredEnv);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, ready: false, service: "open-browser-agent-dispatch" });
});

test("Worker rejects browser origins other than the GitHub Pages site", async () => {
  const response = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/dispatch", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ task_json: goodTask })
  }), env);
  assert.equal(response.status, 403);
});

test("Worker preflight allows only the configured dashboard origin", async () => {
  const allowed = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/dispatch", {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" }
  }), env);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), origin);
  const blocked = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/dispatch", {
    method: "OPTIONS",
    headers: { Origin: "https://attacker.example" }
  }), env);
  assert.equal(blocked.status, 403);
});

test("Worker refuses dispatch without an authenticated GitHub session", async () => {
  const response = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/dispatch", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ task_json: goodTask })
  }), env);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /Sign in with GitHub/);
});

test("GitHub OAuth login uses the registered callback, pins the owner account and signs expiring state", async () => {
  const response = await worker.fetch(new Request("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/login"), env);
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("Location"));
  assert.equal(location.origin, "https://github.com");
  assert.equal(location.pathname, "/login/oauth/authorize");
  assert.equal(location.searchParams.get("client_id"), env.GITHUB_APP_CLIENT_ID);
  assert.equal(location.searchParams.get("redirect_uri"), "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback");
  assert.equal(location.searchParams.get("login"), "sakurachris0-max");
  assert.equal(location.searchParams.get("allow_signup"), "false");
  const cookie = response.headers.get("Set-Cookie");
  assert.match(cookie, /^oba_oauth_state=.+; HttpOnly; Secure; SameSite=Lax; Path=\/auth\/callback; Max-Age=600$/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const state = location.searchParams.get("state");
  assert.ok(state?.includes("."));
  assert.equal(await verifyOAuthState(state, env.SESSION_SECRET), true);
  assert.equal(await verifyOAuthState(state, "a-different-session-secret-that-is-long-enough"), false);
});

test("GitHub OAuth callback rejects invalid or expired state before contacting GitHub", async () => {
  const invalid = await worker.fetch(new Request("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback?code=fake-code&state=invalid.signature"), env);
  assert.equal(invalid.status, 400);
  assert.match(await invalid.text(), /state check failed or expired/i);
});

test("GitHub OAuth callback exchanges code, verifies owner and returns a short-lived dashboard session", async () => {
  const login = await worker.fetch(new Request("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/login"), env);
  const state = new URL(login.headers.get("Location")).searchParams.get("state");
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    requests.push({ url, init });
    if (url === "https://github.com/login/oauth/access_token") {
      const body = JSON.parse(init.body);
      assert.equal(body.client_id, env.GITHUB_APP_CLIENT_ID);
      assert.equal(body.client_secret, env.GITHUB_APP_CLIENT_SECRET);
      assert.equal(body.code, "test-code");
      assert.equal(body.redirect_uri, "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback");
      return new Response(JSON.stringify({ access_token: "ghu_test_token" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url === "https://api.github.com/user") {
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer ghu_test_token");
      return new Response(JSON.stringify({ login: "sakurachris0-max" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("Unexpected external request in OAuth test: " + url);
  };
  try {
    const cookie = login.headers.get("Set-Cookie").split(";")[0];
    const response = await worker.fetch(new Request("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback?code=test-code&state=" + encodeURIComponent(state), {
      headers: { Cookie: cookie }
    }), env);
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Set-Cookie"), /^oba_oauth_state=;.*Max-Age=0$/);
    const destination = new URL(response.headers.get("Location"));
    assert.equal(destination.origin + destination.pathname, "https://sakurachris0-max.github.io/open-browser-agent/");
    const sessionToken = new URLSearchParams(destination.hash.slice(1)).get("session");
    assert.ok(sessionToken);
    const session = await decryptSession(sessionToken, env.SESSION_SECRET);
    assert.equal(session.login, "sakurachris0-max");
    assert.equal(session.accessToken, "ghu_test_token");
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GitHub OAuth login refuses to start without App credentials", async () => {
  const response = await worker.fetch(new Request("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/login"), unconfiguredEnv);
  assert.equal(response.status, 503);
  assert.match(await response.text(), /credentials or session security configuration are not configured/i);
});



test("Worker run lookup requires an authenticated owner session and returns bounded GitHub runs", async () => {
  const token = await encryptSession({
    accessToken: "ghu_test_token",
    login: "sakurachris0-max",
    exp: Math.floor(Date.now() / 1000) + 60
  }, env.SESSION_SECRET);
  const unauthorized = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/runs", {
    headers: { Origin: origin }
  }), env);
  assert.equal(unauthorized.status, 401);

  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    requests.push({ url, init });
    if (url === "https://api.github.com/user") {
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer ghu_test_token");
      return new Response(JSON.stringify({ login: "sakurachris0-max" }), { status: 200 });
    }
    if (url === "https://api.github.com/repos/sakurachris0-max/open-browser-agent/actions/workflows/cloud-browser-agent.yml/runs?per_page=10") {
      return new Response(JSON.stringify({ workflow_runs: [{
        id: 123,
        run_number: 7,
        status: "queued",
        conclusion: null,
        html_url: "https://github.com/sakurachris0-max/open-browser-agent/actions/runs/123",
        created_at: "2026-12-04T10:00:00Z"
      }, {
        id: 999,
        run_number: 8,
        status: "completed",
        conclusion: "success",
        html_url: "https://attacker.example/not-github",
        created_at: "2026-12-04T10:01:00Z"
      }] }), { status: 200 });
    }
    throw new Error("Unexpected request: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://dispatch.example.workers.dev/api/runs", {
      headers: { Origin: origin, Authorization: "Bearer " + token }
    }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    assert.deepEqual(await response.json(), { runs: [{
      id: 123,
      run_number: 7,
      status: "queued",
      conclusion: null,
      html_url: "https://github.com/sakurachris0-max/open-browser-agent/actions/runs/123",
      created_at: "2026-12-04T10:00:00Z"
    }] });
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
