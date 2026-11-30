import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export function isPrivateIPv4(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 2) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && ((b === 31 && c === 196) || (b === 52 && c === 193) || (b === 175 && c === 48)) ) ||
    (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
    (a === 203 && b === 0 && c === 113);
}

function ipv6ToBigInt(address) {
  let value = address.toLowerCase();
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = value.slice(lastColon + 1).split(".").map(Number);
    if (ipv4.length !== 4 || ipv4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    value = value.slice(0, lastColon + 1) + high + ":" + low;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return groups.reduce((result, part) => (result << 16n) | BigInt("0x" + part), 0n);
}

export function isPrivateIPv6(address) {
  const value = ipv6ToBigInt(address);
  if (value === null) return true;
  const prefix = (bits) => value >> BigInt(128 - bits);
  return value === 0n || value === 1n ||
    prefix(3) !== 0x1n ||                    // Only global-unicast 2000::/3 is accepted
    prefix(7) === 0x7en ||                   // Unique-local fc00::/7
    prefix(10) === 0x3fan ||                 // Link-local fe80::/10
    prefix(8) === 0xffn ||                   // Multicast ff00::/8
    prefix(96) === 0xffffn ||                // IPv4-mapped; blocked conservatively
    prefix(32) === 0x20010db8n ||            // Documentation 2001:db8::/32
    prefix(32) === 0x20010000n ||            // Teredo 2001::/32
    prefix(16) === 0x2002n ||                // 6to4 2002::/16
    prefix(28) === 0x2001001n ||             // ORCHIDv1 2001:10::/28
    prefix(28) === 0x2001002n ||             // ORCHIDv2 2001:20::/28
    prefix(20) === 0x3fff0n ||               // Documentation 3fff::/20
    prefix(48) === 0x64ff9b0001n ||          // Local-use NAT64 64:ff9b:1::/48
    prefix(96) === 0x64ff9b0000000000000000n; // Well-known NAT64 prefix
}

export async function assertPublicHttpUrl(value, { resolve = lookup } = {}) {
  const url = value instanceof URL ? value : new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP(S) URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are blocked.");
  if (url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) {
    throw new Error("Only the standard HTTP (80) and HTTPS (443) ports are allowed.");
  }
  const rawHost = url.hostname.toLowerCase();
  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Local and internal hostnames are blocked.");
  }
  const version = isIP(host);
  if (version === 4 && isPrivateIPv4(host)) throw new Error("Private or special-use IPv4 targets are blocked.");
  if (version === 6 && isPrivateIPv6(host)) throw new Error("Private or special-use IPv6 targets are blocked.");
  if (!version) {
    const records = await resolve(host, { all: true, verbatim: true });
    if (!records.length || records.some((record) =>
      (isIP(record.address) === 4 && isPrivateIPv4(record.address)) ||
      (isIP(record.address) === 6 && isPrivateIPv6(record.address))
    )) throw new Error("The target resolves to a private or non-public IP address.");
  }
  return url;
}
