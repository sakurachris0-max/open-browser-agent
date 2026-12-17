import { randomUUID } from "node:crypto";

export function createRunId(env = process.env) {
  const runId = typeof env.GITHUB_RUN_ID === "string" ? env.GITHUB_RUN_ID.trim() : "";
  const attempt = typeof env.GITHUB_RUN_ATTEMPT === "string" ? env.GITHUB_RUN_ATTEMPT.trim() : "";
  if (runId && /^[0-9]{1,30}$/.test(runId)) {
    return attempt && /^[0-9]{1,10}$/.test(attempt) ? `gha-${runId}-${attempt}` : `gha-${runId}`;
  }
  return `local-${randomUUID()}`;
}

export function buildTiming(startedAtMs, finishedAtMs) {
  const start = Number.isFinite(startedAtMs) ? startedAtMs : finishedAtMs;
  const finish = Number.isFinite(finishedAtMs) ? finishedAtMs : start;
  return {
    startedAt: new Date(start).toISOString(),
    finishedAt: new Date(finish).toISOString(),
    durationMs: Math.max(0, Math.round(finish - start))
  };
}
