import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { chromium, type BrowserContext, type Page } from "playwright";
import { z } from "zod";
import { validateTargetUrl } from "./security.js";

const server = new McpServer({ name: "open-browser-agent", version: "0.1.0" });
const profileDir = path.resolve(process.env.OBA_PROFILE_DIR ?? path.join(homedir(), ".open-browser-agent", "profile"));
let context: BrowserContext | undefined;
let page: Page | undefined;
let activeSession = randomUUID();

async function ensureBrowser(): Promise<Page> {
  if (context && page && !page.isClosed()) return page;
  await mkdir(profileDir, { recursive: true });
  context = await chromium.launchPersistentContext(profileDir, {
    headless: process.env.OBA_HEADLESS !== "false",
    viewport: { width: 1440, height: 900 }
  });
  page = context.pages()[0] ?? await context.newPage();
  activeSession = randomUUID();
  return page;
}
function currentPage(): Page {
  if (!page || page.isClosed()) throw new Error("Browser is not open. Call browser_open first.");
  return page;
}

server.registerTool("browser_open", {
  description: "Start or reconnect to the persistent local Chromium browser session.",
  inputSchema: {}
}, async () => {
  const p = await ensureBrowser();
  return { content: [{ type: "text", text: JSON.stringify({ sessionId: activeSession, url: p.url(), title: await p.title(), profileDir }) }] };
});

server.registerTool("browser_navigate", {
  description: "Navigate the active browser tab to an HTTP or HTTPS URL.",
  inputSchema: { url: z.string().url() }
}, async ({ url }) => {
  const target = validateTargetUrl(url);
  const p = await ensureBrowser();
  await p.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
  return { content: [{ type: "text", text: JSON.stringify({ url: p.url(), title: await p.title() }) }] };
});

server.registerTool("browser_snapshot", {
  description: "Read the current page title, URL and visible body text.",
  inputSchema: { maxChars: z.number().int().min(500).max(30000).optional() }
}, async ({ maxChars }) => {
  const p = currentPage();
  const text = (await p.locator("body").innerText({ timeout: 15000 })).slice(0, maxChars ?? 12000);
  return { content: [{ type: "text", text: JSON.stringify({ url: p.url(), title: await p.title(), text }) }] };
});

server.registerTool("browser_click", {
  description: "Click the first element matching a CSS selector.",
  inputSchema: { selector: z.string().min(1).max(1000) }
}, async ({ selector }) => {
  const p = currentPage();
  await p.locator(selector).first().click({ timeout: 15000 });
  return { content: [{ type: "text", text: JSON.stringify({ clicked: selector, url: p.url(), title: await p.title() }) }] };
});

server.registerTool("browser_fill", {
  description: "Fill an input, textarea or contenteditable element selected by CSS.",
  inputSchema: { selector: z.string().min(1).max(1000), value: z.string().max(20000) }
}, async ({ selector, value }) => {
  await currentPage().locator(selector).first().fill(value, { timeout: 15000 });
  return { content: [{ type: "text", text: JSON.stringify({ filled: selector }) }] };
});

server.registerTool("browser_wait", {
  description: "Wait for a CSS selector to become visible.",
  inputSchema: { selector: z.string().min(1).max(1000), timeoutMs: z.number().int().min(100).max(60000).optional() }
}, async ({ selector, timeoutMs }) => {
  await currentPage().locator(selector).first().waitFor({ state: "visible", timeout: timeoutMs ?? 15000 });
  return { content: [{ type: "text", text: JSON.stringify({ visible: selector }) }] };
});

server.registerTool("browser_links", {
  description: "Extract links from the current page.",
  inputSchema: { limit: z.number().int().min(1).max(200).optional() }
}, async ({ limit }) => {
  const p = currentPage();
  const links = await p.locator("a[href]").evaluateAll(nodes =>
    nodes.slice(0, 200).map(node => ({ text: (node.textContent ?? "").trim(), href: (node as HTMLAnchorElement).href }))
  );
  return { content: [{ type: "text", text: JSON.stringify(links.slice(0, limit ?? 50)) }] };
});

server.registerTool("browser_screenshot", {
  description: "Capture the current browser viewport as a PNG image.",
  inputSchema: {}
}, async () => {
  const image = await currentPage().screenshot({ type: "png" });
  return { content: [{ type: "image", data: image.toString("base64"), mimeType: "image/png" }] };
});

server.registerTool("browser_status", {
  description: "Return browser session status without exposing cookies or credentials.",
  inputSchema: {}
}, async () => ({
  content: [{ type: "text", text: JSON.stringify({
    open: Boolean(context && page && !page.isClosed()), sessionId: activeSession,
    url: page && !page.isClosed() ? page.url() : null, profileDir
  }) }]
}));

server.registerTool("browser_close", {
  description: "Close the browser context while retaining its persistent profile.",
  inputSchema: {}
}, async () => {
  if (context) await context.close();
  context = undefined; page = undefined;
  return { content: [{ type: "text", text: "Browser context closed. Persistent profile retained." }] };
});

await server.connect(new StdioServerTransport());
