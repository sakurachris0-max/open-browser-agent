import test from "node:test";
import assert from "node:assert/strict";
import { buildRunSummary } from "../scripts/report-summary.mjs";

test("includes run identity, total duration and per-step duration", () => {
  const summary = buildRunSummary({
    status: "success",
    runId: "gha-420-1",
    durationMs: 1200,
    requestedUrl: "https://example.com",
    finalUrl: "https://example.com/final",
    title: "Example",
    initialHttpStatus: 200,
    timestamp: "2026-12-17T05:00:00.000Z",
    results: [{ index: 0, action: "extract_text", ok: true, durationMs: 300, result: { text: "hello" } }]
  });
  assert.match(summary, /gha-420-1/);
  assert.match(summary, /1200 ms/);
  assert.ok(summary.includes("extract\\_text: OK (300 ms)"));
});

test("escapes HTML-sensitive and Markdown-sensitive untrusted page text", () => {
  const summary = buildRunSummary({
    status: "failed",
    title: '<img src=x onerror="alert(1)"> & *title*',
    results: [{ index: 0, action: "extract_text", ok: false, durationMs: 2, error: "<script>alert(1)</script>" }]
  });
  assert.ok(!summary.includes("<img"));
  assert.ok(!summary.includes("<script>"));
  assert.match(summary, /&lt;img/);
  assert.match(summary, /&amp;/);
});
