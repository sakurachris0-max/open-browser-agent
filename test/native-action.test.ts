import test from "node:test";
import assert from "node:assert/strict";
import { executeNativeAction } from "../src/native-approval.js";

const token = "bridge-secret";
const sessionId = "22222222-3333-4444-8555-666666666666";
const requestId = "11111111-2222-4333-8444-555555555555";

function fakeBridgeFetch(options: {
  browser?: Record<string, unknown>;
  status?: Record<string, unknown>;
  execution?: Record<string, unknown>;
  calls?: Array<{ url: string; init?: RequestInit }>;
} = {}): typeof fetch {
  const calls = options.calls ?? [];
  return async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/browser")) {
      return new Response(JSON.stringify(options.browser ?? {
        ok: true,
        browserDetected: true,
        activePackage: "com.android.chrome",
        origin: "https://example.com",
        browserSessionId: sessionId
      }), { status: 200 });
    }
    if (url.endsWith("/approval-request") && init?.method === "POST") {
      return new Response(JSON.stringify({ ok: true, requestId }), { status: 202 });
    }
    if (url.endsWith("/" + requestId) && init?.method === "GET") {
      return new Response(JSON.stringify(options.status ?? {
        status: "approved",
        browserSessionId: sessionId
      }), { status: 200 });
    }
    if (url.endsWith("/" + requestId + "/execute") && init?.method === "POST") {
      return new Response(JSON.stringify(options.execution ?? {
        ok: true,
        executed: true,
        action: "click",
        targetKind: "text"
      }), { status: 200 });
    }
    throw new Error("Unexpected Bridge request: " + url);
  };
}

test("native action verifies Chrome, obtains approval, then executes the stored request", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const result = await executeNativeAction(
    "click", { text: "Continue" }, undefined, token,
    fakeBridgeFetch({ calls })
  );

  assert.equal(result.executed, true);
  assert.deepEqual(calls.map(call => call.url), [
    "http://127.0.0.1:8765/browser",
    "http://127.0.0.1:8765/approval-request",
    `http://127.0.0.1:8765/approval-request/${requestId}`,
    `http://127.0.0.1:8765/approval-request/${requestId}/execute`
  ]);
  const approvalBody = JSON.parse(String(calls[1]?.init?.body));
  assert.deepEqual(approvalBody, {
    action: "click",
    text: "Continue",
    pageUrl: "https://example.com",
    browserSessionId: sessionId
  });
  const executionBody = JSON.parse(String(calls[3]?.init?.body));
  assert.deepEqual(executionBody, { browserSessionId: sessionId });
});

test("native action fails closed when Bridge does not issue a Chrome session id", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await assert.rejects(
    executeNativeAction(
      "click", { text: "Continue" }, undefined, token,
      fakeBridgeFetch({
        calls,
        browser: {
          ok: true,
          browserDetected: true,
          activePackage: "com.android.chrome",
          origin: "https://example.com",
          browserSessionId: null
        }
      })
    ),
    /did not provide a valid foreground Chrome session id/
  );
  assert.equal(calls.length, 1, "No approval request may be sent without a device-issued session id");
});

test("native action fails closed when Chrome is not foreground", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await assert.rejects(
    executeNativeAction(
      "click", { text: "Continue" }, undefined, token,
      fakeBridgeFetch({
        calls,
        browser: { ok: true, browserDetected: false, activePackage: "com.termux", origin: null, browserSessionId: null }
      })
    ),
    /Chrome must be in the foreground/
  );
  assert.equal(calls.length, 1, "No approval request may be sent when Chrome is not foreground");
});

test("native action fails closed when Chrome origin is unverified", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await assert.rejects(
    executeNativeAction(
      "click", { text: "Continue" }, undefined, token,
      fakeBridgeFetch({
        calls,
        browser: { ok: true, browserDetected: true, activePackage: "com.android.chrome", origin: null, browserSessionId: null }
      })
    ),
    /verified HTTP\(S\) origin/
  );
  assert.equal(calls.length, 1);
});

test("native action does not execute after user denial", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await assert.rejects(
    executeNativeAction(
      "click", { text: "Continue" }, undefined, token,
      fakeBridgeFetch({ calls, status: { status: "denied", browserSessionId: sessionId } })
    ),
    /user denied/
  );
  assert.equal(calls.some(call => call.url.endsWith("/execute")), false);
});

test("native action rejects a status from another browser session", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  await assert.rejects(
    executeNativeAction(
      "click", { text: "Continue" }, undefined, token,
      fakeBridgeFetch({ calls, status: { status: "approved", browserSessionId: "33333333-4444-4555-8666-777777777777" } })
    ),
    /different browser session/
  );
  assert.equal(calls.some(call => call.url.endsWith("/execute")), false);
});

test("native fill requires an exact value and click forbids a value", async () => {
  await assert.rejects(
    executeNativeAction("fill", { text: "Email" }, undefined, token),
    /requires its exact value/
  );
  await assert.rejects(
    executeNativeAction("click", { text: "Submit" }, "unexpected", token),
    /cannot include a fill value/
  );
});
