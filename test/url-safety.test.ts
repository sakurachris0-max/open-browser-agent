import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateIPv4, isPrivateIPv6, assertPublicHttpUrl } from "../scripts/url-safety.mjs";

test("blocks private and special-use IPv4 ranges", () => {
  for (const address of [
    "0.0.0.1", "10.0.0.1", "100.64.0.1", "127.0.0.1",
    "169.254.169.254", "172.16.0.1", "192.0.0.1", "192.0.2.1",
    "192.31.196.1", "192.52.193.1", "192.88.99.1", "192.168.1.1",
    "192.175.48.1", "198.18.0.1", "198.51.100.1", "203.0.113.1",
    "224.0.0.1", "240.0.0.1"
  ]) assert.equal(isPrivateIPv4(address), true, address);
  for (const address of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "192.0.1.1", "192.2.1.1"]) {
    assert.equal(isPrivateIPv4(address), false, address);
  }
});

test("blocks private, transition and special-use IPv6 ranges", () => {
  for (const address of [
    "::", "::1", "::192.0.2.1", "100::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1",
    "2001:db8::1", "2001::1", "2002:a9fe:a9fe::1",
    "::ffff:192.168.1.1", "64:ff9b::a9fe:a9fe"
  ]) assert.equal(isPrivateIPv6(address), true, address);
  assert.equal(isPrivateIPv6("2606:4700:4700::1111"), false);
});

test("rejects non-standard public TCP ports", async () => {
  await assert.rejects(assertPublicHttpUrl("https://example.com:8080/"), /standard HTTP/);
  await assert.rejects(assertPublicHttpUrl("http://example.com:8443/"), /standard HTTP/);
  assert.equal((await assertPublicHttpUrl("https://example.com:443/")).port, "");
  assert.equal((await assertPublicHttpUrl("http://example.com:80/")).port, "");
});

test("rejects unsafe URL schemes, credentials and local targets", async () => {
  await assert.rejects(assertPublicHttpUrl("file:///etc/passwd"), /Only HTTP\(S\)/);
  await assert.rejects(assertPublicHttpUrl("https://user:pass@example.com"), /credentials/);
  await assert.rejects(assertPublicHttpUrl("http://localhost"), /Local and internal/);
  await assert.rejects(assertPublicHttpUrl("http://127.0.0.1"), /IPv4/);
  await assert.rejects(assertPublicHttpUrl("http://169.254.169.254"), /IPv4/);
  await assert.rejects(assertPublicHttpUrl("http://192.31.196.1"), /IPv4/);
  await assert.rejects(assertPublicHttpUrl("http://192.52.193.1"), /IPv4/);
  await assert.rejects(assertPublicHttpUrl("http://192.175.48.1"), /IPv4/);
  await assert.rejects(assertPublicHttpUrl("http://[::1]"), /IPv6/);
  await assert.rejects(assertPublicHttpUrl("http://[64:ff9b::a9fe:a9fe]"), /IPv6/);
});

test("accepts syntactically valid public IP targets", async () => {
  assert.equal((await assertPublicHttpUrl("https://1.1.1.1/")).hostname, "1.1.1.1");
  assert.equal((await assertPublicHttpUrl("https://[2606:4700:4700::1111]/")).protocol, "https:");
});

test("rejects a hostname if any DNS answer is private or special-use", async () => {
  const resolve = async (_host, options) => {
    assert.deepEqual(options, { all: true, verbatim: true });
    return [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.8", family: 4 }
    ];
  };
  await assert.rejects(
    assertPublicHttpUrl("https://mixed.example.test/", { resolve }),
    /private or non-public IP/
  );
});

test("rejects hostnames with no DNS answers", async () => {
  await assert.rejects(
    assertPublicHttpUrl("https://empty.example.test/", { resolve: async () => [] }),
    /private or non-public IP/
  );
});

test("accepts hostnames only when every DNS answer is public", async () => {
  const resolve = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ];
  const url = await assertPublicHttpUrl("https://public.example.test/", { resolve });
  assert.equal(url.hostname, "public.example.test");
});
