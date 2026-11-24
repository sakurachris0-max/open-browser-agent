import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { chromium } from "playwright";

const rawUrl = process.env.TARGET_URL ?? "";
const outputDir = process.env.ARTIFACT_DIR ?? "artifacts";

function isPrivateIPv4(address) {
  const p = address.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivateIPv6(address) {
  const value = address.toLowerCase();
  return value === "::" || value === "::1" ||
    value.startsWith("fc") || value.startsWith("fd") ||
    value.startsWith("fe8") || value.startsWith("fe9") ||
    value.startsWith("fea") || value.startsWith("feb") ||
    value.startsWith("ff") || value.startsWith("::ffff:") ||
    value.startsWith("2001:db8:");
}

async function assertPublicHttpUrl(value) {
  const url = value instanceof URL ? value : new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP(S) URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are blocked.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Local and internal hostnames are blocked.");
  }
  const version = isIP(host);
  if (version === 4 && isPrivateIPv4(host)) throw new Error("Private IPv4 targets are blocked.");
  if (version === 6 && isPrivateIPv6(host)) throw new Error("Private IPv6 targets are blocked.");
  if (!version) {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records.length || records.some((record) =>
      (isIP(record.address) === 4 && isPrivateIPv4(record.address)) ||
      (isIP(record.address) === 6 && isPrivateIPv6(record.address))
    )) throw new Error("The target resolves to a private or non-public IP address.");
  }
  return url;
}

let browser;
try {
  await assertPublicHttpUrl(rawUrl);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let blockedRequest = null;
  await page.route("**/*", async (route) => {
    try {
      await assertPublicHttpUrl(route.request().url());
      await route.continue();
    } catch (error) {
      blockedRequest = error instanceof Error ? error.message : String(error);
      await route.abort("blockedbyclient");
    }
  });

  const response = await page.goto(rawUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  if (blockedRequest) throw new Error(`A request was blocked: ${blockedRequest}`);
  const title = await page.title();
  const text = (await page.locator("body").innerText({ timeout: 15000 }).catch(() => "")).slice(0, 12000);
  await page.screenshot({ path: `${outputDir}/browser.png`, fullPage: true });
  const report = {
    status: response && response.ok() ? "success" : "completed_with_http_status",
    requestedUrl: rawUrl,
    finalUrl: page.url(),
    httpStatus: response?.status() ?? null,
    title,
    visibleText: text,
    screenshot: "browser.png",
    timestamp: new Date().toISOString()
  };
  const { mkdir, writeFile } = await import("node:fs/promises");
  await mkdir(outputDir, { recursive: true });
  await writeFile(`${outputDir}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, visibleText: text.slice(0, 1000) }, null, 2));
  if (!response?.ok()) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
