import test from "node:test";
import assert from "node:assert/strict";
import { buildRunSummary } from "../scripts/report-summary.mjs";

test("builds a successful summary with extracted content and links", () => {
  const summary = buildRunSummary({
    status: "success", requestedUrl: "https://example.com", finalUrl: "https://example.com/",
    title: "Example Domain", initialHttpStatus: 200, timestamp: "2026-11-24T12:00:00.000Z",
    results: [
      { index: 0, action: "extract_text", ok: true, result: { text: "Hello world" } },
      { index: 1, action: "extract_links", ok: true, result: { links: [{ text: "More", href: "https://example.com/more" }] } }
    ]
  }, "https://github.com/example/run");
  assert.match(summary, /SUCCESS/);
  assert.match(summary, /Hello world/);
  assert.match(summary, /Links returned: 1/);
  assert.match(summary, /Open this GitHub Actions run/);
  assert.match(summary, /report\.json/);
});
test("escapes untrusted page text before placing it in Markdown", () => {
  const summary = buildRunSummary({ status: "success", results: [{ index: 0, action: "extract_text", ok: true, result: { text: "<script>alert(1)</script> | *bold*" } }] });
  assert.doesNotMatch(summary, /<script>/);
  assert.match(summary, /\\\|/);
  assert.match(summary, /\\\*/);
});
test("summarizes failed runs and parse errors", () => {
  const summary = buildRunSummary({ status: "failed", error: "TASK_JSON is not valid JSON." });
  assert.match(summary, /FAILED/);
  assert.match(summary, /TASK\\_JSON is not valid JSON/);
});
