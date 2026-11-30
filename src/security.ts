import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export function validateTargetUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error("Invalid URL. Provide a complete http:// or https:// address."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// targets are allowed.");
  }
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are not allowed.");
  return url;
}

function isPrivateIPv4(address: string): boolean {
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
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113);
}

function ipv6ToBigInt(address: string): bigint | null {
  let value = address.toLowerCase();
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = value.slice(lastColon + 1).split(".").map(Number);
    if (ipv4.length !== 4 || ipv4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const high = ((ipv4[0]! << 8) | ipv4[1]!).toString(16);
    const low = ((ipv4[2]! << 8) | ipv4[3]!).toString(16);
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

function isPrivateIPv6(address: string): boolean {
  const value = ipv6ToBigInt(address);
  if (value === null) return true;
  const prefix = (bits: number) => value >> BigInt(128 - bits);
  return value === 0n || value === 1n ||
    prefix(3) !== 0x1n ||
    prefix(7) === 0x7en ||
    prefix(10) === 0x3fan ||
    prefix(8) === 0xffn ||
    prefix(96) === 0xffffn ||
    prefix(32) === 0x20010db8n ||
    prefix(32) === 0x20010000n ||
    prefix(16) === 0x2002n ||
    prefix(28) === 0x2001001n ||
    prefix(28) === 0x2001002n ||
    prefix(20) === 0x3fff0n ||
    prefix(48) === 0x64ff9b0001n ||
    prefix(96) === 0x64ff9b0000000000000000n;
}

/**
 * Best-effort destination guard for every browser request, including redirects
 * and subresources. DNS is checked before Chromium is allowed to continue.
 * Network-level egress filtering is still required to eliminate DNS TOCTOU races.
 */
export async function assertPublicTargetUrl(
  raw: string,
  resolve: typeof lookup = lookup
): Promise<URL> {
  const url = validateTargetUrl(raw);
  const rawHost = url.hostname.toLowerCase();
  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  // The MCP integration suite uses a loopback HTTP fixture; this opt-in is
  // accepted only in an explicitly marked Node test process.
  if (process.env.NODE_ENV === "test" && process.env.OBA_TEST_ALLOW_LOOPBACK === "true" &&
      (host === "127.0.0.1" || host === "::1" || host === "localhost")) return url;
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
    )) {
      throw new Error("The target resolves to a private or non-public IP address.");
    }
  }
  return url;
}

/**
 * Local browser clicks and form filling are disabled unless explicitly opted in.
 * This is an opt-in switch, not a per-action human approval mechanism.
 */
export function assertInteractionEnabled(
  allowInteractions: boolean = process.env.OBA_ALLOW_INTERACTIONS === "true"
): void {
  if (!allowInteractions) {
    throw new Error("Browser interactions are disabled. Set OBA_ALLOW_INTERACTIONS=true only for a trusted, explicitly authorized task.");
  }
}
