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
  } as NodeJS.ProcessEnv), /session is missing/);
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
