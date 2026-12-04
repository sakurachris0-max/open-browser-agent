const PINNED_WORKER = "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev";
const DASHBOARD_ORIGIN = "https://sakurachris0-max.github.io";
const MAX_TASK_BYTES = 9_000;
const MAX_DISPATCH_BODY_BYTES = 11_000;

type CloudTask = {
  startUrl: string;
  steps: Array<Record<string, unknown>>;
};

export type CloudRun = {
  id: number;
  run_number: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
};

function exactKeys(value: Record<string, unknown>, allowed: string[], required: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function assertHttpUrl(raw: unknown, label: string): asserts raw is string {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error(`${label} must be an HTTP(S) URL no longer than 2,048 characters.`);
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error(`${label} must be a valid HTTP(S) URL.`); }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
    throw new Error(`${label} must use HTTP(S) without embedded credentials.`);
  }
}

export function validateCloudTaskJson(raw: string): CloudTask {
  if (typeof raw !== "string" || !raw.trim() || new TextEncoder().encode(raw).byteLength > MAX_TASK_BYTES) {
    throw new Error("Cloud task must be non-empty and no larger than 9,000 bytes.");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("Cloud task is not valid JSON."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Cloud task must be an object.");
  const task = parsed as Record<string, unknown>;
  if (!exactKeys(task, ["startUrl", "steps"], ["startUrl", "steps"]) || !Array.isArray(task.steps) || task.steps.length < 1 || task.steps.length > 12) {
    throw new Error("Cloud task must contain only startUrl and 1–12 read-only steps.");
  }
  assertHttpUrl(task.startUrl, "startUrl");
  for (const rawStep of task.steps) {
    if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) throw new Error("Cloud task contains an invalid step.");
    const step = rawStep as Record<string, unknown>;
    switch (step.action) {
      case "navigate":
        if (!exactKeys(step, ["action", "url"], ["action", "url"])) throw new Error("Invalid navigate step.");
        assertHttpUrl(step.url, "navigate URL");
        break;
      case "wait":
        if (!exactKeys(step, ["action", "selector", "timeoutMs"], ["action", "selector"]) ||
          typeof step.selector !== "string" || !step.selector.length || step.selector.length > 1000 ||
          (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || Number(step.timeoutMs) < 100 || Number(step.timeoutMs) > 30_000))) {
          throw new Error("Invalid wait step.");
        }
        break;
      case "extract_text":
        if (!exactKeys(step, ["action", "selector", "maxChars"], ["action", "selector"]) ||
          typeof step.selector !== "string" || !step.selector.length || step.selector.length > 1000 ||
          (step.maxChars !== undefined && (!Number.isInteger(step.maxChars) || Number(step.maxChars) < 100 || Number(step.maxChars) > 8000))) {
          throw new Error("Invalid extract_text step.");
        }
        break;
      case "extract_links":
        if (!exactKeys(step, ["action", "selector", "limit"], ["action"]) ||
          (step.selector !== undefined && (typeof step.selector !== "string" || !step.selector.length || step.selector.length > 1000)) ||
          (step.limit !== undefined && (!Number.isInteger(step.limit) || Number(step.limit) < 1 || Number(step.limit) > 50))) {
          throw new Error("Invalid extract_links step.");
        }
        break;
      case "extract_metadata":
      case "screenshot":
        if (!exactKeys(step, ["action"], ["action"])) throw new Error(`Invalid ${String(step.action)} step.`);
        break;
      default:
        throw new Error("Cloud dispatch is read-only. Interaction actions are not allowed.");
    }
  }
  return task as CloudTask;
}

function resolveWorker(env: NodeJS.ProcessEnv): string {
  const configured = (env.OBA_CLOUD_DISPATCH_URL || PINNED_WORKER).replace(/\/$/, "");
  if (configured !== PINNED_WORKER) throw new Error("Cloud dispatch URL is pinned; custom Worker hosts are not allowed.");
  return PINNED_WORKER;
}

async function credentials(
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch
): Promise<{ worker: string; session: string }> {
  if (env.OBA_CLOUD_DISPATCH_ENABLED !== "true") throw new Error("Cloud dispatch is disabled. Set OBA_CLOUD_DISPATCH_ENABLED=true to opt in.");
  const worker = resolveWorker(env);
  let session = env.OBA_CLOUD_SESSION;
  if (!session) {
    const bridgeToken = env.OBA_ANDROID_BRIDGE_TOKEN;
    if (!bridgeToken) {
      throw new Error("Cloud session is not configured. Transfer it from the mobile dashboard to Android Bridge, then set OBA_ANDROID_BRIDGE_TOKEN for the MCP process.");
    }
    if (bridgeToken.length > 256) throw new Error("Android Bridge token has an invalid length.");
    let response: Response;
    try {
      response = await fetchImpl("http://127.0.0.1:8765/cloud-session", {
        method: "GET",
        headers: { "Accept": "application/json", "Authorization": `Bearer ${bridgeToken}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
    } catch {
      throw new Error("Android Bridge is unavailable at 127.0.0.1:8765. Start the Bridge service and transfer a fresh GitHub session.");
    }
    const body = await parseResponse(response, "Android Bridge session lookup");
    if (typeof body.session !== "string" || body.session.length < 40 || body.session.length > 4200) {
      throw new Error("Android Bridge returned an invalid or expired cloud session.");
    }
    session = body.session;
  }
  return { worker, session };
}

async function parseResponse(response: Response, label: string): Promise<Record<string, unknown>> {
  let body: unknown;
  try { body = await response.json(); } catch { throw new Error(`${label} returned a non-JSON response (HTTP ${response.status}).`); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(`${label} returned an invalid response.`);
  if (!response.ok) {
    const message = typeof (body as Record<string, unknown>).error === "string" ? (body as Record<string, unknown>).error : `HTTP ${response.status}`;
    throw new Error(`${label} failed: ${message}`);
  }
  return body as Record<string, unknown>;
}

export async function dispatchCloudTask(
  taskJson: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; message: string; workflowUrl: string; runsUrl: string }> {
  validateCloudTaskJson(taskJson);
  const requestBody = JSON.stringify({ task_json: taskJson });
  if (new TextEncoder().encode(requestBody).byteLength > MAX_DISPATCH_BODY_BYTES) {
    throw new Error("Serialized cloud dispatch request exceeds the Worker 11,000-byte body limit.");
  }
  const { worker, session } = await credentials(env, fetchImpl);
  const response = await fetchImpl(worker + "/api/dispatch", {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "Authorization": `Bearer ${session}`,
      "Origin": DASHBOARD_ORIGIN
    },
    body: JSON.stringify({ task_json: taskJson })
  });
  const body = await parseResponse(response, "Cloud dispatch");
  if (body.ok !== true || typeof body.message !== "string" || typeof body.workflowUrl !== "string" || typeof body.runsUrl !== "string") {
    throw new Error("Cloud dispatch returned an incomplete acceptance response.");
  }
  const workflow = new URL(body.workflowUrl);
  const runs = new URL(body.runsUrl);
  if (workflow.origin !== "https://github.com" || workflow.pathname !== "/sakurachris0-max/open-browser-agent/actions/workflows/cloud-browser-agent.yml" ||
      runs.origin !== "https://github.com" || runs.pathname !== "/sakurachris0-max/open-browser-agent/actions") {
    throw new Error("Cloud dispatch returned an unexpected GitHub destination.");
  }
  return { ok: true, message: body.message, workflowUrl: workflow.href, runsUrl: runs.href };
}

export async function getCloudRuns(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch
): Promise<CloudRun[]> {
  const { worker, session } = await credentials(env, fetchImpl);
  const response = await fetchImpl(worker + "/api/runs", {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "Authorization": `Bearer ${session}`,
      "Origin": DASHBOARD_ORIGIN
    },
    cache: "no-store"
  });
  const body = await parseResponse(response, "Cloud run lookup");
  if (!Array.isArray(body.runs)) throw new Error("Cloud run lookup returned an invalid runs list.");
  return body.runs.filter((run): run is CloudRun => {
    if (!run || typeof run !== "object") return false;
    const item = run as Record<string, unknown>;
    if (!Number.isSafeInteger(item.id) || !Number.isSafeInteger(item.run_number) ||
        typeof item.status !== "string" || !(typeof item.conclusion === "string" || item.conclusion === null) ||
        typeof item.html_url !== "string" || typeof item.created_at !== "string") return false;
    try {
      const url = new URL(item.html_url);
      return url.origin === "https://github.com" && /^\/sakurachris0-max\/open-browser-agent\/actions\/runs\/\d+$/.test(url.pathname);
    } catch { return false; }
  });
}
