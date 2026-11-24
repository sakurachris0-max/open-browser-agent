import test from "node:test";
import assert from "node:assert/strict";
import { encryptSession, decryptSession, validateTaskJson } from "../src/index.js";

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
