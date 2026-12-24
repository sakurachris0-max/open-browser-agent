import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { chromium, type BrowserContext, type Page } from "playwright";
import { z } from "zod/v4";
import { assertInteractionEnabled, validateTargetUrl } from "./security.js";
import { ApprovalRegistry, type ApprovalAction } from "./approval.js";
import { planTask } from "./planner.js";

const server = new McpServer({ name: "open-browser-agent", version: "0.1.0" });
const profileDir = path.resolve(process.env.OBA_PROFILE_DIR ?? path.join(homedir(), ".open-browser-agent", "profile"));
let context: BrowserContext | undefined;
let page: Page | undefined;
let activeSession = randomUUID();
const approvals = new ApprovalRegistry();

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

server.registerTool("browser_plan_task", {
  description: "Create a bounded, schema-validated plan using a configured local OpenAI-compatible LLM.",
  inputSchema: {
    intent: z.string().min(1).max(4000),
    context: z.unknown().optional()
  }
}, async ({ intent, context }) => {
  const plan = await planTask(intent, context);
  return { content: [{ type: "text", text: JSON.stringify(plan) }] };
});

server.registerTool("browser_request_action_approval", {
  description: "Request exact, short-lived approval for a login, purchase, message, or deployment action.",
  inputSchema: {
    taskId: z.string().min(1).max(128),
    runId: z.string().min(1).max(128),
    action: z.enum(["login", "purchase", "send_message", "deploy"]),
    target: z.string().min(1).max(2000),
    parameters: z.unknown()
  }
}, async ({ taskId, runId, action, target, parameters }) => {
  const request = approvals.request(taskId, runId, action as ApprovalAction, target, parameters);
  return { content: [{ type: "text", text: JSON.stringify({
    requestId: request.requestId,
    status: request.status,
    taskId: request.taskId,
    runId: request.runId,
    action: request.action,
    target: request.target,
    parameterDigest: request.parameterDigest,
    expiresAt: request.expiresAt
  }) }] };
});

server.registerTool("browser_grant_action_approval", {
  description: "Grant a pending approval only after explicit authenticated user approval; requires OBA_APPROVAL_HOST_SECRET.",
  inputSchema: {
    requestId: z.string().uuid(),
    approvedBy: z.string().min(1).max(256)
  }
}, async ({ requestId, approvedBy }) => {
  const granted = approvals.grant(requestId, approvedBy, process.env.OBA_APPROVAL_HOST_SECRET ?? "");
  return { content: [{ type: "text", text: JSON.stringify({
    requestId: granted.requestId,
    status: granted.status,
    action: granted.action,
    target: granted.target,
    expiresAt: granted.expiresAt
  }) }] };
});

server.registerTool("browser_deny_action_approval", {
  description: "Deny or cancel a pending consequential action approval.",
  inputSchema: { requestId: z.string().uuid(), reason: z.enum(["deny", "cancel"]) }
}, async ({ requestId, reason }) => {
  if (reason === "cancel") approvals.cancel(requestId); else approvals.deny(requestId);
  const result = approvals.get(requestId);
  return { content: [{ type: "text", text: JSON.stringify({ requestId, status: result?.status ?? "not_found" }) }] };
});

const ApprovedBrowserAction = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("login"),
    username: z.string().max(10000),
    password: z.string().max(10000),
    usernameSelector: z.string().min(1).max(1000),
    passwordSelector: z.string().min(1).max(1000),
    submitSelector: z.string().min(1).max(1000)
  }).strict(),
  z.object({
    action: z.literal("purchase"),
    formFields: z.array(z.object({ selector: z.string().min(1).max(1000), value: z.string().max(10000) }).strict()).min(1).max(50),
    confirmSelector: z.string().min(1).max(1000)
  }).strict(),
  z.object({
    action: z.literal("send_message"),
    recipient: z.string().max(10000),
    message: z.string().max(10000),
    recipientSelector: z.string().min(1).max(1000),
    messageSelector: z.string().min(1).max(1000),
    sendSelector: z.string().min(1).max(1000)
  }).strict()
]);

server.registerTool("browser_execute_approved_action", {
  description: "Execute exactly one approved login, purchase, or message action. Requires OBA_ALLOW_INTERACTIONS=true and one-time approval.",
  inputSchema: {
    approvalRequestId: z.string().uuid(),
    taskId: z.string().min(1).max(128),
    runId: z.string().min(1).max(128),
    target: z.string().min(1).max(2000),
    parameters: ApprovedBrowserAction
  }
}, async ({ approvalRequestId, taskId, runId, target, parameters }) => {
  assertInteractionEnabled();
  const action = parameters.action;
  const consumed = approvals.consume(approvalRequestId, taskId, runId, action, target, parameters);
  const targetUrl = validateTargetUrl(target);
  const p = await ensureBrowser();
  await p.goto(targetUrl.href, { waitUntil: "domcontentloaded", timeout: 45000 });

  if (parameters.action === "login") {
    await p.locator(parameters.usernameSelector).first().fill(parameters.username, { timeout: 15000 });
    await p.locator(parameters.passwordSelector).first().fill(parameters.password, { timeout: 15000 });
    await p.locator(parameters.submitSelector).first().click({ timeout: 15000 });
  } else if (parameters.action === "purchase") {
    for (const field of parameters.formFields) {
      await p.locator(field.selector).first().fill(field.value, { timeout: 15000 });
    }
    await p.locator(parameters.confirmSelector).first().click({ timeout: 15000 });
  } else {
    await p.locator(parameters.recipientSelector).first().fill(parameters.recipient, { timeout: 15000 });
    await p.locator(parameters.messageSelector).first().fill(parameters.message, { timeout: 15000 });
    await p.locator(parameters.sendSelector).first().click({ timeout: 15000 });
  }
  return { content: [{ type: "text", text: JSON.stringify({
    status: "dispatched",
    runId,
    taskId,
    action,
    approvalRequestId,
    url: p.url(),
    title: await p.title(),
    outcome: "Remote state was dispatched but not yet verified"
  }) }] };
});

server.registerTool("browser_dispatch_approved_deployment", {
  description: "Dispatch one approved GitHub Actions workflow deployment. Requires GITHUB_TOKEN and OBA_APPROVAL_HOST_SECRET.",
  inputSchema: {
    approvalRequestId: z.string().uuid(),
    taskId: z.string().min(1).max(128),
    runId: z.string().min(1).max(128),
    target: z.string().regex(/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.-]+\/[-A-Za-z0-9_.-]+\/[-A-Za-z0-9_.\/-]+$/),
    inputs: z.record(z.string(), z.unknown()).optional()
  }
}, async ({ approvalRequestId, taskId, runId, target, inputs }) => {
  const parameters = { inputs: inputs ?? {} };
  approvals.consume(approvalRequestId, taskId, runId, "deploy", target, parameters);
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is required for approved deployment dispatch.");
  const [owner, repo, workflow, ref] = target.split("/");
  if (!owner || !repo || !workflow || !ref) throw new Error("Invalid deployment target.");
  const apiUrl = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/, "");
  const response = await fetch(`${apiUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      "user-agent": "open-browser-agent"
    },
    body: JSON.stringify({ ref, inputs: inputs ?? {} })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Deployment dispatch failed with HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  return { content: [{ type: "text", text: JSON.stringify({
    status: "dispatched",
    runId,
    taskId,
    action: "deploy",
    target,
    outcome: "Workflow dispatch accepted; verification requires a subsequent workflow status check"
  }) }] };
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
        const target = validateTargetUrl(step.url);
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
