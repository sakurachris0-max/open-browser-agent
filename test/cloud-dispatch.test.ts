import test from "node:test";
import assert from "node:assert/strict";
import { dispatchCloudTask, getCloudRuns, validateCloudTaskJson } from "../src/cloud-dispatch.js";

const task = JSON.stringify({
  startUrl: "https://example.com",
  steps: [
    { action: "extract_text", selector: "body", maxChars: 2000 },
    { action: "screenshot" }
  ]
});
const env = {
  OBA_CLOUD_DISPATCH_ENABLED: "true",
  OBA_CLOUD_SESSION: "short-lived-encrypted-session"
} as NodeJS.ProcessEnv;

test("cloud task validator accepts bounded read-only tasks", () => {
  assert.equal(validateCloudTaskJson(task).startUrl, "https://example.com");
});

test("cloud task validator rejects interaction actions, unsafe URLs and unknown fields", () => {
  assert.throws(() => validateCloudTaskJson(JSON.stringify({
    startUrl: "https://example.com",
    steps: [{ action: "click", selector: "#buy" }]
  })), /read-only/);
  assert.throws(() => validateCloudTaskJson(JSON.stringify({
    startUrl: "https://example.com", extra: true, steps: [{ action: "screenshot" }]
  })));
  assert.throws(() => validateCloudTaskJson(JSON.stringify({
    startUrl: "https://example.com", steps: [{ action: "navigate", url: "javascript:alert(1)" }]
  })));
  assert.throws(() => validateCloudTaskJson(JSON.stringify({
    startUrl: "https://example.com", steps: [{ action: "extract_text", selector: "body", unexpected: true }]
  })));
});

test("cloud dispatch requires explicit opt-in and a short-lived session", async () => {
  await assert.rejects(() => dispatchCloudTask(task, {} as NodeJS.ProcessEnv), /disabled/);
  await assert.rejects(() => dispatchCloudTask(task, {
    OBA_CLOUD_DISPATCH_ENABLED: "true"
  } as NodeJS.ProcessEnv), /not configured/);
});

test("cloud dispatch pins the Worker host and sends only validated read-only tasks", async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const fetchMock: typeof fetch = async (input, init) => {
    captured = { url: String(input), init: init ?? {} };
    return new Response(JSON.stringify({
      ok: true,
      message: "accepted",
      workflowUrl: "https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/cloud-browser-agent.yml",
      runsUrl: "https://github.com/sakurachris0-max/open-browser-agent/actions"
    }), { status: 200 });
  };
  const result = await dispatchCloudTask(task, env, fetchMock);
  assert.equal(result.ok, true);
  assert.equal(captured?.url, "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/dispatch");
  const headers = new Headers(captured?.init.headers);
  assert.equal(headers.get("Authorization"), `Bearer ${env.OBA_CLOUD_SESSION}`);
  assert.equal(headers.get("Origin"), "https://sakurachris0-max.github.io");
  assert.equal(JSON.parse(String(captured?.init.body)).task_json, task);
  await assert.rejects(() => dispatchCloudTask(task, {
    ...env, OBA_CLOUD_DISPATCH_URL: "https://attacker.example"
  } as NodeJS.ProcessEnv, fetchMock), /pinned/);
});

test("cloud run lookup uses the same pinned authenticated Worker and validates returned links", async () => {
  let requestUrl = "";
  let requestHeaders = new Headers();
  const fetchMock: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify({
      runs: [{
        id: 123,
        run_number: 4,
        status: "queued",
        conclusion: null,
        html_url: "https://github.com/sakurachris0-max/open-browser-agent/actions/runs/123",
        created_at: "2026-12-04T10:00:00Z"
      }, {
        id: 456,
        run_number: 5,
        status: "completed",
        conclusion: "success",
        html_url: "https://attacker.example/phishing",
        created_at: "2026-12-04T10:01:00Z"
      }]
    }), { status: 200 });
  };
  const runs = await getCloudRuns(env, fetchMock);
  assert.equal(requestUrl, "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/runs");
  assert.equal(requestHeaders.get("Authorization"), `Bearer ${env.OBA_CLOUD_SESSION}`);
  assert.equal(requestHeaders.get("Origin"), "https://sakurachris0-max.github.io");
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.id, 123);
});


test("cloud dispatch obtains the encrypted OAuth session from the authenticated local Android Bridge", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const bridgeEnv = {
    OBA_CLOUD_DISPATCH_ENABLED: "true",
    OBA_ANDROID_BRIDGE_TOKEN: "local-bridge-token"
  } as NodeJS.ProcessEnv;
  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    if (url === "http://127.0.0.1:8765/cloud-session") {
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer local-bridge-token");
      return new Response(JSON.stringify({ session: "a".repeat(16) + "." + "b".repeat(80), expiresInSeconds: 600 }), { status: 200 });
    }
    if (url === "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/dispatch") {
      assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${"a".repeat(16)}.${"b".repeat(80)}`);
      return new Response(JSON.stringify({
        ok: true,
        message: "accepted",
        workflowUrl: "https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/cloud-browser-agent.yml",
        runsUrl: "https://github.com/sakurachris0-max/open-browser-agent/actions"
      }), { status: 200 });
    }
    throw new Error("Unexpected request: " + url);
  };
  const result = await dispatchCloudTask(task, bridgeEnv, fetchMock);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.url, "http://127.0.0.1:8765/cloud-session");
  assert.equal(calls[1]?.url, "https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/dispatch");
});

test("cloud dispatch rejects JSON escaping expansion before contacting the Worker", async () => {
  const oversized = JSON.stringify({
    startUrl: "https://example.com",
    steps: Array.from({ length: 8 }, () => ({
      action: "wait",
      selector: "\\\\".repeat(500)
    }))
  });
  assert.doesNotThrow(() => validateCloudTaskJson(oversized));
  const serializedRequest = JSON.stringify({ task_json: oversized });
  assert.ok(new TextEncoder().encode(serializedRequest).byteLength > 11_000);
  let called = false;
  await assert.rejects(
    () => dispatchCloudTask(oversized, env, async () => {
      called = true;
      throw new Error("Worker must not be called");
    }),
    /serialized cloud dispatch request exceeds/i
  );
  assert.equal(called, false);
});
