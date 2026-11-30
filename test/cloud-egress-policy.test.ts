import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("cloud runner installs and verifies IPv4/IPv6 destination and UDP egress controls", async () => {
  const workflow = await readFile(new URL("../.github/workflows/cloud-browser-agent.yml", import.meta.url), "utf8");
  for (const cidr of [
    "127.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16",
    "192.168.0.0/16", "192.31.196.0/24", "192.52.193.0/24", "192.175.48.0/24"
  ]) assert.match(workflow, new RegExp(cidr.replaceAll(".", "\\.")));
  for (const cidr of [
    "::/96", "::ffff:0:0/96", "64:ff9b::/96", "64:ff9b:1::/48",
    "2001:10::/28", "2001:20::/28", "3fff::/20", "fc00::/7", "fe80::/10"
  ]) assert.match(workflow, new RegExp(cidr.replaceAll(":", "\\:")));
  const udpV4 = workflow.indexOf('sudo iptables -I OUTPUT 1 -p udp -j REJECT');
  const dnsV4 = workflow.indexOf('sudo iptables -I OUTPUT 1 -d "$dns" -p udp --dport 53 -j ACCEPT');
  const udpV6 = workflow.indexOf('sudo ip6tables -I OUTPUT 1 -p udp -j REJECT');
  const dnsV6 = workflow.indexOf('sudo ip6tables -I OUTPUT 1 -d "$dns" -p udp --dport 53 -j ACCEPT');
  assert.ok(udpV4 >= 0 && dnsV4 > udpV4, "IPv4 DNS exception must be inserted ahead of the UDP deny");
  assert.ok(udpV6 >= 0 && dnsV6 > udpV6, "IPv6 DNS exception must be inserted ahead of the UDP deny");
  assert.match(workflow, /iptables -C OUTPUT -p udp -j REJECT/);
  assert.match(workflow, /ip6tables -C OUTPUT -p udp -j REJECT/);
  assert.match(workflow, /iptables -C OUTPUT -d "\$dns" -p tcp --dport 53 -j ACCEPT/);
  assert.match(workflow, /ip6tables -C OUTPUT -d "\$dns" -p tcp --dport 53 -j ACCEPT/);
  assert.ok(workflow.includes("/run/systemd/resolve/resolv.conf"));
  assert.match(workflow, /resolvectl dns/);
  assert.match(workflow, /Configured DNS resolver endpoints discovered/);
  assert.match(workflow, /sort -u/);
  assert.match(workflow, /Verify DNS resolution through restricted egress/);
  assert.ok(workflow.includes("getent ahosts example.com"));
  assert.match(workflow, /systemd-resolved upstream resolvers/);
});

test("cloud browser workflow is manual-dispatch only", async () => {
  const workflow = await readFile(new URL("../.github/workflows/cloud-browser-agent.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^  push:/m, "browser tasks must not start automatically on source pushes");
});

test("cloud Chromium explicitly disables QUIC", async () => {
  const runner = await readFile(new URL("../scripts/cloud-browser-run.mjs", import.meta.url), "utf8");
  assert.match(runner, /args:\s*\["--disable-quic"\]/);
  const urlSafety = await readFile(new URL("../scripts/url-safety.mjs", import.meta.url), "utf8");
  assert.match(urlSafety, /Only the standard HTTP \(80\) and HTTPS \(443\) ports are allowed/);
});
