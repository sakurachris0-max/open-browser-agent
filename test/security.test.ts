import test from "node:test";
import assert from "node:assert/strict";
import { validateTargetUrl } from "../src/security.js";

test("accepts HTTP and HTTPS URLs", () => {
  assert.equal(validateTargetUrl("https://example.com").hostname, "example.com");
  assert.equal(validateTargetUrl("http://localhost:3000").port, "3000");
});
test("rejects non-web protocols", () => {
  assert.throws(() => validateTargetUrl("file:///etc/passwd"), /Only http/);
  assert.throws(() => validateTargetUrl("javascript:alert(1)"), /Invalid URL|Only http/);
});
test("rejects embedded credentials", () => {
  assert.throws(() => validateTargetUrl("https://user:pass@example.com"), /credentials/);
});

import { assertInteractionEnabled } from "../src/security.js";

test("requires explicit opt-in for browser interactions", () => {
  assert.throws(() => assertInteractionEnabled(false), /OBA_ALLOW_INTERACTIONS=true/);
  assert.doesNotThrow(() => assertInteractionEnabled(true));
});
