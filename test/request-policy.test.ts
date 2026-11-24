import test from "node:test";
import assert from "node:assert/strict";
import { assertReadOnlyPublicRequest } from "../scripts/request-policy.mjs";

test("allows GET and HEAD only after public URL validation", async () => {
  const checked = [];
  const validatePublicUrl = async (url) => { checked.push(url); };
  await assertReadOnlyPublicRequest({ method: () => "GET", url: () => "https://example.com/" }, validatePublicUrl);
  await assertReadOnlyPublicRequest({ method: () => "HEAD", url: () => "https://example.com/status" }, validatePublicUrl);
  assert.deepEqual(checked, ["https://example.com/", "https://example.com/status"]);
});

test("rejects state-changing methods before URL validation", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    let validated = false;
    await assert.rejects(
      assertReadOnlyPublicRequest({ method: () => method, url: () => "https://example.com/" }, async () => { validated = true; }),
      /Only read-only GET\/HEAD/
    );
    assert.equal(validated, false, method + " must be rejected before URL validation");
  }
});

test("propagates public URL validation failures", async () => {
  await assert.rejects(
    assertReadOnlyPublicRequest(
      { method: () => "GET", url: () => "http://127.0.0.1/" },
      async () => { throw new Error("Private or special-use IPv4 targets are blocked."); }
    ),
    /Private or special-use IPv4/
  );
});
