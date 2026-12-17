import { summarizeAudit } from "./audit-summary.mjs";

import { spawnSync } from "node:child_process";

const npmExecPath = process.env.npm_execpath;
if (!npmExecPath) {
  console.log("Dependency audit diagnostic skipped: npm_execpath is unavailable.");
} else {
  const result = spawnSync(process.execPath, [npmExecPath, "audit", "--json"], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024
  });
  try {
    const audit = JSON.parse(result.stdout || "");
    const report = summarizeAudit(audit);
    console.log("Dependency audit diagnostic (informational; no packages changed):");
    console.log(JSON.stringify(report, null, 2));
  } catch {
    console.log("Dependency audit diagnostic could not parse npm output.");
    if (result.stderr) console.log(result.stderr.slice(0, 2000));
    if (result.error) console.log(String(result.error));
  }
}
