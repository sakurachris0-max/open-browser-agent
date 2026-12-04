import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { chromium, type BrowserContext, type Page } from "playwright";
import { z } from "zod";
import { assertInteractionEnabled, validateTargetUrl } from "./security.js";
import { clearApprovalRequests, consumeApprovalRequest } from "./approval.js";
import { dispatchCloudTask, getCloudRuns } from "./cloud-dispatch.js";
import { executeNativeAction, requestNativeApproval, type NativeTargetDescriptor } from "./native-approval.js";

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
  if (process.env.OBA_READ_ONLY === "true") {
    await context.route("**/*", async (route) => {
      const method = route.request().method();
      if (method !== "GET" && method !== "HEAD") {
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    });
  }
  page = context.pages()[0] ?? await context.newPage();
  clearApprovalRequests(activeSession);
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
  description: "Click the first CSS selector match in the MCP Playwright browser. This is not native Android execution. Requires OBA_ALLOW_INTERACTIONS=true and a matching one-time approvalRequestId.",
  inputSchema: { selector: z.string().min(1).max(1000), approvalRequestId: z.string().uuid() }
}, async ({ selector, approvalRequestId }) => {
  assertInteractionEnabled();
  consumeApprovalRequest(approvalRequestId, "click", selector, activeSession);
  const p = currentPage();
  await p.locator(selector).first().click({ timeout: 15000 });
  return { content: [{ type: "text", text: JSON.stringify({ clicked: selector, url: p.url(), title: await p.title() }) }] };
});

server.registerTool("browser_fill", {
  description: "Fill an input, textarea or contenteditable element in the MCP Playwright browser. This is not native Android execution. Requires OBA_ALLOW_INTERACTIONS=true and a matching one-time approvalRequestId.",
  inputSchema: { selector: z.string().min(1).max(1000), value: z.string().max(20000), approvalRequestId: z.string().uuid() }
}, async ({ selector, value, approvalRequestId }) => {
  assertInteractionEnabled();
  consumeApprovalRequest(approvalRequestId, "fill", selector, activeSession, value);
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

server.registerTool("browser_native_action", {
  description: "Click or fill one exact target in foreground Chrome on the Android device. The Bridge verifies the current origin, requests a one-time native confirmation, then executes only the approved target. Does not use Playwright or CSS selectors.",
  inputSchema: {
    action: z.enum(["click", "fill"]),
    target: z.union([
      z.object({ viewId: z.string().min(1).max(200) }).strict(),
      z.object({ text: z.string().min(1).max(500) }).strict(),
      z.object({ contentDescription: z.string().min(1).max(500) }).strict()
    ]),
    value: z.string().max(20_000).optional()
  }
}, async ({ action, target, value }) => {
  assertInteractionEnabled();
  if (action === "fill" && value === undefined) {
    throw new Error("A native fill action requires the exact value to be confirmed.");
  }
  if (action === "click" && value !== undefined) {
    throw new Error("A native click action cannot include a fill value.");
  }
  const result = await executeNativeAction(
    action,
    target as NativeTargetDescriptor,
    value,
    activeSession,
    process.env.OBA_ANDROID_BRIDGE_TOKEN ?? ""
  );
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
});

server.registerTool("browser_approve_action", {
  description: "Request explicit one-time human confirmation in the native Android Bridge app for an action description. Accepts exactly one native Accessibility target descriptor (viewId, text, or contentDescription); this is not a CSS selector. This approval-only operation does not execute the action on Android or in the separate MCP Playwright browser. Requires OBA_ALLOW_INTERACTIONS=true and OBA_ANDROID_BRIDGE_TOKEN.",
  inputSchema: {
    action: z.enum(["click", "fill"]),
    target: z.union([
      z.object({ viewId: z.string().min(1).max(200) }).strict(),
      z.object({ text: z.string().min(1).max(500) }).strict(),
      z.object({ contentDescription: z.string().min(1).max(500) }).strict()
    ]),
    value: z.string().max(20000).optional()
  }
}, async ({ action, target, value }) => {
  assertInteractionEnabled();
  if (action === "fill" && value === undefined) throw new Error("A fill approval requires the exact value to be confirmed.");
  if (action === "click" && value !== undefined) throw new Error("A click approval cannot include a fill value.");
  const p = currentPage();
  await requestNativeApproval(
    action, target as NativeTargetDescriptor, value, p.url(), activeSession,
    process.env.OBA_ANDROID_BRIDGE_TOKEN ?? ""
  );
  return { content: [{ type: "text", text: JSON.stringify({
    action, target, oneTime: true, humanConfirmed: true,
    executionMode: "approval_only_no_action_executed"
  }) }] };
});

server.registerTool("browser_close", {
  description: "Close the browser context while retaining its persistent profile.",
  inputSchema: {}
}, async () => {
  if (context) await context.close();
  clearApprovalRequests(activeSession);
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
  z.object({ action: z.literal("click"), selector: z.string().min(1).max(1000), approvalRequestId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("fill"), selector: z.string().min(1).max(1000), value: z.string().max(20000), approvalRequestId: z.string().uuid() }).strict(),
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
        const target = validateTargetUrl(step.url);
        const p = await ensureBrowser();
        await p.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
        result = { url: p.url(), title: await p.title() };
      } else if (step.action === "click") {
        assertInteractionEnabled();
        consumeApprovalRequest(step.approvalRequestId, "click", step.selector, activeSession);
        const p = currentPage();
        await p.locator(step.selector).first().click({ timeout: 15000 });
        result = { url: p.url(), title: await p.title() };
      } else if (step.action === "fill") {
        assertInteractionEnabled();
        consumeApprovalRequest(step.approvalRequestId, "fill", step.selector, activeSession, step.value);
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

server.registerTool("cloud_browser_dispatch", {
  description: "Dispatch a bounded, read-only browser task to the pinned Cloudflare Worker and GitHub Actions runner. Requires explicit cloud opt-in and a short-lived dashboard session.",
  inputSchema: { taskJson: z.string().min(1).max(9000) }
}, async ({ taskJson }) => {
  const result = await dispatchCloudTask(taskJson);
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
});

server.registerTool("cloud_browser_runs", {
  description: "List recent cloud browser workflow runs through the authenticated, pinned Cloudflare Worker.",
  inputSchema: {}
}, async () => {
  const runs = await getCloudRuns();
  return { content: [{ type: "text", text: JSON.stringify({ runs }) }] };
});

await server.connect(new StdioServerTransport());
