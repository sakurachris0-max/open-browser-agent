import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

test("cloud runner rejects a private target before starting Chromium", async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), "oba-url-guard-"));
  try {
    const run = spawnSync(process.execPath, ["scripts/cloud-browser-run.mjs"], {
      encoding: "utf8",
      env: {
        ...process.env,
        TARGET_URL: "http://127.0.0.1/",
        TASK_JSON: "",
        ARTIFACT_DIR: outputDir,
        GITHUB_RUN_URL: ""
      },
      timeout: 15000
    });
    assert.equal(run.status, 1, run.stderr || run.stdout);
    const report = JSON.parse(await readFile(path.join(outputDir, "report.json"), "utf8"));
    assert.equal(report.status, "failed");
    assert.match(report.error, /IPv4/);
    assert.equal(report.finalUrl, undefined);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
