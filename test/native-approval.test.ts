import test from "node:test";
import assert from "node:assert/strict";
import { requestNativeApproval } from "../src/native-approval.js";

const token = "bridge-secret";
const requestId = "11111111-2222-4333-8444-555555555555";

test("native approval waits for the Android user decision and binds the exact action", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/approval-request") && init?.method === "POST") {
      return new Response(JSON.stringify({ ok: true, requestId }), { status: 202 });
    }
    return new Response(JSON.stringify({ status: "approved", browserSessionId: "browser-session" }), { status: 200 });
  };

  await requestNativeApproval("fill", { text: "Email" }, "person@example.com", "https://example.com/form", "browser-session", token, fakeFetch);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.url, "http://127.0.0.1:8765/approval-request");
  assert.equal(calls[0]?.init?.headers && (calls[0].init.headers as Record<string, string>).Authorization, "Bearer bridge-secret");
  const payload = JSON.parse(String(calls[0]?.init?.body));
  assert.deepEqual(payload, {
    action: "fill", text: "Email", value: "person@example.com",
    pageUrl: "https://example.com", browserSessionId: "browser-session"
  });
  assert.equal(calls[1]?.url, `http://127.0.0.1:8765/approval-request/${requestId}`);
});

test("native approval rejects an explicit user denial", async () => {
  const fakeFetch: typeof fetch = async (input, init) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ ok: true, requestId }), { status: 202 });
    return new Response(JSON.stringify({ status: "denied", browserSessionId: "browser-session" }), { status: 200 });
  };
  await assert.rejects(
    requestNativeApproval("click", { viewId: "com.example:id/submit" }, undefined, "https://example.com", "browser-session", token, fakeFetch),
    /user denied/
  );
});

test("native approval fails closed when the Bridge token is absent", async () => {
  await assert.rejects(
    requestNativeApproval("click", "#submit", undefined, "https://example.com", "browser-session", "", async () => {
      throw new Error("fetch must not be called");
    }),
    /OBA_ANDROID_BRIDGE_TOKEN/
  );
});

test("native approval rejects a non-HTTP page URL before contacting Android", async () => {
  let called = false;
  await assert.rejects(
    requestNativeApproval("click", "#submit", undefined, "javascript:alert(1)", "browser-session", token, async () => {
      called = true;
      throw new Error("fetch must not be called");
    }),
    /not eligible/
  );
  assert.equal(called, false);
});

test("native approval rejects a result from another browser session", async () => {
  const fakeFetch: typeof fetch = async (input, init) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ ok: true, requestId }), { status: 202 });
    return new Response(JSON.stringify({ status: "approved", browserSessionId: "another-session" }), { status: 200 });
  };
  await assert.rejects(
    requestNativeApproval("click", "#submit", undefined, "https://example.com", "browser-session", token, fakeFetch),
    /different browser session/
  );
});

test("native approval rejects an oversized UTF-8 payload before contacting Android", async () => {
  let called = false;
  await assert.rejects(
    requestNativeApproval("fill", { text: "Message" }, "😀".repeat(17_000), "https://example.com", "browser-session", token, async () => {
      called = true;
      throw new Error("fetch must not be called");
    }),
    /65,536-byte limit/
  );
  assert.equal(called, false);
});
