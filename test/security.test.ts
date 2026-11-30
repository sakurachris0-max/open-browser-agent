import test from "node:test";
import assert from "node:assert/strict";
import { validateTargetUrl, assertPublicTargetUrl } from "../src/security.js";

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


test("async browser URL guard rejects local and private literal targets", async () => {
  await assert.rejects(assertPublicTargetUrl("http://localhost/"), /Local and internal/);
  await assert.rejects(assertPublicTargetUrl("http://127.0.0.1/"), /IPv4/);
  await assert.rejects(assertPublicTargetUrl("http://10.0.0.8/"), /IPv4/);
  await assert.rejects(assertPublicTargetUrl("http://[::1]/"), /IPv6/);
  await assert.rejects(assertPublicTargetUrl("http://[fc00::1]/"), /IPv6/);
  await assert.rejects(assertPublicTargetUrl("http://[3fff::1]/"), /IPv6/);
  await assert.rejects(assertPublicTargetUrl("http://[64:ff9b:1::1]/"), /IPv6/);
  await assert.rejects(assertPublicTargetUrl("http://[2001:10::1]/"), /IPv6/);
  await assert.rejects(assertPublicTargetUrl("http://[2001:20::1]/"), /IPv6/);
});

test("async browser URL guard rejects mixed public/private DNS answers", async () => {
  const resolver = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.8", family: 4 }
  ];
  await assert.rejects(assertPublicTargetUrl("https://mixed.example.test/", resolver as never), /private or non-public IP/);
});

test("async browser URL guard accepts only public DNS answers", async () => {
  const resolver = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ];
  const url = await assertPublicTargetUrl("https://public.example.test/", resolver as never);
  assert.equal(url.hostname, "public.example.test");
});
