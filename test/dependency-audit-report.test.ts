import test from "node:test";
import assert from "node:assert/strict";
import { summarizeAudit } from "../scripts/dependency-audit-report.mjs";

test("summarizes direct and transitive npm audit findings without losing advisory detail", () => {
  const report = summarizeAudit({
    vulnerabilities: {
      "direct-package": {
        severity: "high",
        isDirect: true,
        range: "<2.0.0",
        via: [{ title: "Direct advisory", url: "https://example.com/advisory", range: "<2.0.0" }],
        fixAvailable: false
      },
      "transitive-package": {
        severity: "moderate",
        isDirect: false,
        range: "1.0.0 - 1.2.0",
        via: ["direct-package"],
        fixAvailable: { name: "transitive-package", version: "1.2.1", isSemVerMajor: false }
      }
    },
    metadata: { vulnerabilities: { total: 2, high: 1, moderate: 1 } }
  });
  assert.deepEqual(report.totals, { total: 2, high: 1, moderate: 1 });
  assert.equal(report.findings.length, 2);
  assert.equal(report.findings[0].advisories[0].title, "Direct advisory");
  assert.equal(report.findings[1].advisories.length, 0);
});

test("handles an empty audit result", () => {
  assert.deepEqual(summarizeAudit({}), { totals: {}, findings: [] });
});
