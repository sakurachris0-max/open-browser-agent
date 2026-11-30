import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { chromium, type BrowserContext, type Page } from "playwright";
import { z } from "zod";
import { assertInteractionEnabled, assertPublicTargetUrl, validateTargetUrl } from "./security.js";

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
    viewport: { width: 1440, height: 900 },
    // Service Workers can bypass context routing; block them so every network request is intercepted.
    serviceWorkers: "block"
  });
  // Block WebSockets until they have an equivalent destination policy.
  // Register before creating/reusing pages so no page can open an unguarded socket.
  await context.routeWebSocket("**/*", async (socket) => {
    await socket.close({ code: 1008, reason: "WebSocket connections are disabled by browser security policy." });
  });

  // Route every HTTP request through a no-auto-redirect fetch. Playwright's normal
  // route.continue() only intercepts the first URL in a redirect chain; maxRedirects: 0
  // lets us reject 3xx responses before Chromium can follow an unchecked Location.
  // Network-level egress filtering is still required to eliminate DNS TOCTOU races.
  await context.route("**/*", async (route) => {
    try {
      await assertPublicTargetUrl(route.request().url());
      if (process.env.OBA_READ_ONLY === "true") {
        const method = route.request().method();
        if (method !== "GET" && method !== "HEAD") {
          await route.abort("blockedbyclient");
          return;
        }
      }
      const response = await route.fetch({ maxRedirects: 0 });
      const status = response.status();
      if (status >= 300 && status < 400 && status !== 304) {
        await route.abort("blockedbyclient");
        return;
      }
      await route.fulfill({ response });
    } catch {
      await route.abort("blockedbyclient");
    }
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
  const target = await assertPublicTargetUrl(url);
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
  description: "Click the first CSS selector match. Requires OBA_ALLOW_INTERACTIONS=true.",
  inputSchema: { selector: z.string().min(1).max(1000) }
}, async ({ selector }) => {
  assertInteractionEnabled();
  const p = currentPage();
  await p.locator(selector).first().click({ timeout: 15000 });
  return { content: [{ type: "text", text: JSON.stringify({ clicked: selector, url: p.url(), title: await p.title() }) }] };
});

server.registerTool("browser_fill", {
  description: "Fill an input, textarea or contenteditable element. Requires OBA_ALLOW_INTERACTIONS=true.",
  inputSchema: { selector: z.string().min(1).max(1000), value: z.string().max(20000) }
}, async ({ selector, value }) => {
  assertInteractionEnabled();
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
  description: "Extract bounded HTTP(S) links from the current page; unsafe schemes and credential-bearing URLs are discarded.",
  inputSchema: { limit: z.number().int().min(1).max(200).optional() }
}, async ({ limit }) => {
  const p = currentPage();
  const links = await p.locator("a[href]").evaluateAll(nodes =>
    nodes.slice(0, 200).flatMap(node => {
      const anchor = node as HTMLAnchorElement;
      const href = anchor.href;
      if (href.length > 2000) return [];
      try {
        const parsed = new URL(href);
        if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) return [];
        return [{ text: (anchor.textContent ?? "").trim().slice(0, 300), href: parsed.href }];
      } catch {
        return [];
      }
    })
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


server.registerTool("browser_accessibility_snapshot", {
  description: "Return Playwright's accessibility snapshot for the current page.",
  inputSchema: { maxChars: z.number().int().min(500).max(30000).optional() }
}, async ({ maxChars }) => {
  const p = currentPage();
  const snapshot = await p.locator("body").ariaSnapshot();
  return { content: [{ type: "text", text: JSON.stringify({ url: p.url(), title: await p.title(), accessibility: snapshot.slice(0, maxChars ?? 16000) }) }] };
});

const WorkflowStep = z.discriminatedUnion("action", [
  z.object({ action: z.literal("navigate"), url: z.string().url() }).strict(),
  z.object({ action: z.literal("click"), selector: z.string().min(1).max(1000) }).strict(),
  z.object({ action: z.literal("fill"), selector: z.string().min(1).max(1000), value: z.string().max(20000) }).strict(),
  z.object({ action: z.literal("wait"), selector: z.string().min(1).max(1000), timeoutMs: z.number().int().min(100).max(60000).optional() }).strict(),
  z.object({ action: z.literal("snapshot"), maxChars: z.number().int().min(500).max(30000).optional() }).strict()
]);

server.registerTool("browser_run_steps", {
  description: "Execute a bounded sequence of browser actions in order; stops on the first failed step and returns a trace.",
  inputSchema: { steps: z.array(WorkflowStep).min(1).max(25) }
}, async ({ steps }) => {
  const runId = randomUUID();
  const results: Array<{ index: number; action: string; ok: boolean; result?: unknown; error?: string }> = [];
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index]!;
    try {
      let result: unknown;
      if (step.action === "navigate") {
        const target = await assertPublicTargetUrl(step.url);
        const p = await ensureBrowser();
        await p.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
        result = { url: p.url(), title: await p.title() };
      } else if (step.action === "click") {
        assertInteractionEnabled();
        const p = currentPage();
        await p.locator(step.selector).first().click({ timeout: 15000 });
        result = { url: p.url(), title: await p.title() };
      } else if (step.action === "fill") {
        assertInteractionEnabled();
        await currentPage().locator(step.selector).first().fill(step.value, { timeout: 15000 });
        result = { filled: step.selector };
      } else if (step.action === "wait") {
        await currentPage().locator(step.selector).first().waitFor({ state: "visible", timeout: step.timeoutMs ?? 15000 });
        result = { visible: step.selector };
      } else {
        const p = currentPage();
        result = { url: p.url(), title: await p.title(), text: (await p.locator("body").innerText()).slice(0, step.maxChars ?? 8000) };
      }
      results.push({ index, action: step.action, ok: true, result });
    } catch (error) {
      results.push({ index, action: step.action, ok: false, error: error instanceof Error ? error.message : String(error) });
      break;
    }
  }
  const success = results.length === steps.length && results.every(item => item.ok);
  return { content: [{ type: "text", text: JSON.stringify({ runId, status: success ? "completed" : "failed", completedSteps: results.length, totalSteps: steps.length, results }) }], isError: !success };
});

await server.connect(new StdioServerTransport());
