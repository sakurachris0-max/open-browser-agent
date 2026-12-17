import { spawnSync } from "node:child_process";

export function summarizeAudit(audit) {
  const vulnerabilities = audit && typeof audit === "object" ? audit.vulnerabilities ?? {} : {};
  const findings = Object.entries(vulnerabilities).map(([name, item]) => ({
    package: name,
    severity: item?.severity ?? "unknown",
    direct: Boolean(item?.isDirect),
    range: item?.range ?? null,
    advisories: (Array.isArray(item?.via) ? item.via : [])
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        title: entry.title ?? "Untitled advisory",
        url: entry.url ?? null,
        range: entry.range ?? null
      })),
    fixAvailable: item?.fixAvailable ?? false
  }));
  return {
    totals: audit?.metadata?.vulnerabilities ?? {},
    findings
  };
}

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
