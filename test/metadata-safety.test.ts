import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeCanonicalUrl, sanitizeMetadataResult, sanitizeExtractedLinks } from "../scripts/metadata-safety.mjs";

test("accepts bounded public HTTP and HTTPS canonical URLs", () => {
  assert.equal(sanitizeCanonicalUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(sanitizeCanonicalUrl("http://example.com/"), "http://example.com/");
});

test("rejects unsafe schemes and credential-bearing canonical URLs", () => {
  assert.equal(sanitizeCanonicalUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeCanonicalUrl("file:///etc/passwd"), null);
  assert.equal(sanitizeCanonicalUrl("https://user:secret@example.com/"), null);
});

test("rejects malformed, empty, and oversized canonical values before URL parsing", () => {
  assert.equal(sanitizeCanonicalUrl("not a URL"), null);
  assert.equal(sanitizeCanonicalUrl("  "), null);
  assert.equal(sanitizeCanonicalUrl(`https://example.com/${"a".repeat(2000)}`), null);
  assert.equal(sanitizeCanonicalUrl(null), null);
});

test("bounds all metadata fields and heading output", () => {
  const result = sanitizeMetadataResult({
    title: "T".repeat(700),
    description: "D".repeat(1200),
    openGraphTitle: "O".repeat(1200),
    openGraphDescription: "G".repeat(1200),
    canonical: "https://example.com/canonical",
    headings: [
      { level: 1, text: "H".repeat(400) },
      { level: 4, text: "invalid level" },
      { level: 2, text: "  Second heading  " }
    ]
  });
  assert.equal(result.title.length, 500);
  assert.equal(result.description.length, 1000);
  assert.equal(result.openGraphTitle.length, 1000);
  assert.equal(result.openGraphDescription.length, 1000);
  assert.equal(result.canonical, "https://example.com/canonical");
  assert.deepEqual(result.headings, [
    { level: 1, text: "H".repeat(300) },
    { level: 2, text: "Second heading" }
  ]);
});

test("normalizes unexpected metadata shapes into a safe empty result", () => {
  assert.deepEqual(sanitizeMetadataResult(null), {
    title: "",
    description: null,
    openGraphTitle: null,
    openGraphDescription: null,
    canonical: null,
    headings: []
  });
  assert.deepEqual(sanitizeMetadataResult({ headings: "not-an-array", title: 123 }), {
    title: "",
    description: null,
    openGraphTitle: null,
    openGraphDescription: null,
    canonical: null,
    headings: []
  });
});

test("caps metadata headings at twenty and ignores empty headings", () => {
  const headings = Array.from({ length: 25 }, (_, index) => ({ level: 3, text: `Heading ${index}` }));
  headings.unshift({ level: 1, text: "   " });
  assert.equal(sanitizeMetadataResult({ headings }).headings.length, 20);
});

test("sanitizes extracted links, rejecting credentials and oversized URLs", () => {
  const links = sanitizeExtractedLinks([
    { text: " Safe link ", href: "https://example.com/path" },
    { text: "Credential URL", href: "https://user:secret@example.com/" },
    { text: "Unsafe scheme", href: "javascript:alert(1)" },
    { text: "Too long", href: `https://example.com/${"a".repeat(2000)}` },
    null,
    { text: "   ", href: "http://example.org/" }
  ]);
  assert.deepEqual(links, [
    { text: "Safe link", href: "https://example.com/path" },
    { text: "", href: "http://example.org/" }
  ]);
});

test("caps extracted links at the requested safe maximum", () => {
  const links = Array.from({ length: 60 }, (_, index) => ({
    text: `Link ${index}`,
    href: `https://example.com/${index}`
  }));
  assert.equal(sanitizeExtractedLinks(links, 50).length, 50);
  assert.equal(sanitizeExtractedLinks(links, 1000).length, 50);
});
