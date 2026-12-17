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
