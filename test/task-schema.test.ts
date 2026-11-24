import test from "node:test";
import assert from "node:assert/strict";
import { parseTaskJson } from "../scripts/task-schema.mjs";

const validTask = {
  startUrl: "https://example.com",
  steps: [
    { action: "extract_text", selector: "body", maxChars: 2000 },
    { action: "extract_links", limit: 5 },
    { action: "extract_metadata" },
    { action: "screenshot" }
  ]
};

test("parses a valid bounded read-only task", () => {
  assert.deepEqual(parseTaskJson(JSON.stringify(validTask)), validTask);
});

test("rejects malformed JSON with a focused message", () => {
  assert.throws(() => parseTaskJson("{not-json"), /not valid JSON/);
});

test("rejects unsupported actions and unknown fields", () => {
  assert.throws(() => parseTaskJson(JSON.stringify({
    startUrl: "https://example.com",
    steps: [{ action: "click", selector: "button" }]
  })), /supported read-only schema/);
  assert.throws(() => parseTaskJson(JSON.stringify({
    ...validTask,
    adminOverride: true
  })), /supported read-only schema/);
});

test("rejects empty plans and plans over the step limit", () => {
  assert.throws(() => parseTaskJson(JSON.stringify({ startUrl: "https://example.com", steps: [] })), /supported read-only schema/);
  assert.throws(() => parseTaskJson(JSON.stringify({
    startUrl: "https://example.com",
    steps: Array.from({ length: 13 }, () => ({ action: "screenshot" }))
  })), /supported read-only schema/);
});

test("rejects payloads beyond the input size limit", () => {
  assert.throws(() => parseTaskJson("x".repeat(9001)), /9,000-character safety limit/);
});

test("rejects empty input instead of silently interpreting it as a task", () => {
  assert.throws(() => parseTaskJson("  "), /is empty/);
});
