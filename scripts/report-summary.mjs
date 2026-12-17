function clean(value, max = 1200) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/[\\*_{}\[\]()#+.!|>~]/g, "\\$&")
    .split(String.fromCharCode(96)).join("\\\\" + String.fromCharCode(96))
    .replace(/[\r\n]+/g, " ")
    .slice(0, max);
}
export function buildRunSummary(report, runUrl = "") {
  const status = report?.status === "success" ? "SUCCESS" : "FAILED";
  const lines = [
    "# Cloud Browser Agent — Run summary", "",
    "**Status:** " + status,
    "**Run ID:** " + clean(report?.runId || "not available", 100),
    "**Duration:** " + clean(report?.durationMs ?? "not available", 30) + " ms",
    "**Requested URL:** " + clean(report?.requestedUrl || "not available", 500),
    "**Final URL:** " + clean(report?.finalUrl || "not available", 500),
    "**Page title:** " + clean(report?.title || "not available", 300),
    "**HTTP status:** " + clean(report?.initialHttpStatus ?? "not available", 30),
    "**Timestamp (UTC):** " + clean(report?.timestamp || "not available", 80), ""
  ];
  if (report?.error) lines.push("## Error", "", clean(report.error, 1500), "");
  if (Array.isArray(report?.results)) {
    lines.push("## Step results", "");
    for (const item of report.results) {
      lines.push("- Step " + (Number(item.index) + 1) + " — " + clean(item.action, 80) + ": " + (item.ok ? "OK" : "FAILED") + " (" + clean(item.durationMs ?? "n/a", 30) + " ms)");
      if (item.error) lines.push("  - Error: " + clean(item.error, 800));
      const result = item.result;
      if (typeof result?.text === "string") lines.push("  - Extracted text: " + clean(result.text, 1400));
      if (Array.isArray(result?.links)) {
        lines.push("  - Links returned: " + result.links.length);
        for (const link of result.links.slice(0, 10)) lines.push("  - " + clean(link.text || "(no link text)", 120) + " — " + clean(link.href, 300));
      }
      if (result?.screenshot) lines.push("  - Screenshot: browser.png");
    }
    lines.push("");
  }
  lines.push("## Files", "", "- report.json — complete machine-readable result", "- browser.png — full-page browser screenshot", "- summary.md — this human-readable summary", "");
  if (runUrl && /^https:\\/\\//.test(runUrl)) lines.push("[Open this GitHub Actions run](" + runUrl + ")", "");
  return lines.join("\\n");
}
