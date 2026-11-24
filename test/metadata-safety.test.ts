import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeCanonicalUrl } from "../scripts/metadata-safety.mjs";

test("accepts bounded public HTTP and HTTPS canonical URLs", () => {
  assert.equal(sanitizeCanonicalUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(sanitizeCanonicalUrl("http://example.com/"), "http://example.com/");
});

test("rejects unsafe schemes and credential-bearing canonical URLs", () => {
  assert.equal(sanitizeCanonicalUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeCanonicalUrl("file:///etc/passwd"), null);
  assert.equal(sanitizeCanonicalUrl("https://user:secret@example.com/"), null);
});

test("rejects malformed, empty, and oversized canonical values", () => {
  assert.equal(sanitizeCanonicalUrl("not a URL"), null);
  assert.equal(sanitizeCanonicalUrl("  "), null);
  assert.equal(sanitizeCanonicalUrl(`https://example.com/${"a".repeat(2000)}`), null);
  assert.equal(sanitizeCanonicalUrl(null), null);
});
