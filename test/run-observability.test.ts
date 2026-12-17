import test from "node:test";
import assert from "node:assert/strict";
import { createRunId, buildTiming } from "../scripts/run-observability.mjs";

test("uses a stable GitHub Actions run and attempt identity", () => {
  assert.equal(createRunId({ GITHUB_RUN_ID: "420", GITHUB_RUN_ATTEMPT: "2" }), "gha-420-2");
  assert.equal(createRunId({ GITHUB_RUN_ID: "420" }), "gha-420");
});

test("rejects malformed external run identifiers and creates a local UUID identity", () => {
  const id = createRunId({ GITHUB_RUN_ID: "../420", GITHUB_RUN_ATTEMPT: "0" });
  assert.match(id, /^local-[0-9a-f-]{36}$/);
});

test("builds deterministic ISO timestamps and a non-negative duration", () => {
  assert.deepEqual(buildTiming(1000, 1750), {
    startedAt: "1970-01-01T00:00:01.000Z",
    finishedAt: "1970-01-01T00:00:01.750Z",
    durationMs: 750
  });
  assert.equal(buildTiming(2000, 1000).durationMs, 0);
});
