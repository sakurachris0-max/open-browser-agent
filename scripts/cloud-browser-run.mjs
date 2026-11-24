import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { chromium } from "playwright";
import { z } from "zod";
import { buildRunSummary } from "./report-summary.mjs";
import { assertPublicHttpUrl } from "./url-safety.mjs";

const rawUrl = process.env.TARGET_URL ?? "https://example.com";
const rawTask = process.env.TASK_JSON ?? "";
const outputDir = process.env.ARTIFACT_DIR ?? "artifacts";
const runUrl = process.env.GITHUB_RUN_URL ?? "";

const selector = z.string().min(1).max(1000);
const stepSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("navigate"), url: z.string().url() }).strict(),
  z.object({ action: z.literal("wait"), selector, timeoutMs: z.number().int().min(100).max(30000).optional() }).strict(),
  z.object({ action: z.literal("extract_text"), selector, maxChars: z.number().int().min(100).max(8000).optional() }).strict(),
  z.object({ action: z.literal("extract_links"), selector: selector.optional(), limit: z.number().int().min(1).max(50).optional() }).strict(),
  z.object({ action: z.literal("screenshot") }).strict()
]);
const taskSchema = z.object({
  startUrl: z.string().url(),
  steps: z.array(stepSchema).min(1).max(12)
}).strict();

async function saveReport(report) {
  await writeFile(`${outputDir}/report.json`, JSON.stringify(report, null, 2));
  const summary = buildRunSummary(report, runUrl);
  await writeFile(`${outputDir}/summary.md`, summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  console.log(JSON.stringify(report, null, 2));
}

let browser;
await mkdir(outputDir, { recursive: true });

try {
  let task;
  if (rawTask.trim()) {
    if (rawTask.length > 9000) throw new Error("TASK_JSON exceeds the 9,000-character safety limit.");
    let parsed;
    try { parsed = JSON.parse(rawTask); }
    catch { throw new Error("TASK_JSON is not valid JSON. Paste the complete JSON as one line, without surrounding quotes."); }
    const validated = taskSchema.safeParse(parsed);
    if (!validated.success) throw new Error(`TASK_JSON does not match the supported read-only schema: ${validated.error.issues.map((issue) => issue.message).join("; ")}`);
    task = validated.data;
  } else {
    task = {
      startUrl: rawUrl,
      steps: [
        { action: "extract_text", selector: "body", maxChars: 8000 },
        { action: "extract_links", limit: 30 }
      ]
    };
  }

  await assertPublicHttpUrl(task.startUrl);
  browser = await chromium.launch({ headless: true });
  // Use one context-level policy so popups share the same request guard.
  // Service workers are disabled because they can otherwise bypass normal routing.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
    acceptDownloads: false
  });
  const page = await context.newPage();
  let blockedRequest = null;
  await context.route("**/*", async (route) => {
    try {
      const request = route.request();
      if (!["GET", "HEAD"].includes(request.method())) {
        throw new Error("Only read-only GET/HEAD browser requests are allowed.");
      }
      await assertPublicHttpUrl(request.url());
      await route.continue();
    } catch (error) {
      blockedRequest = error instanceof Error ? error.message : String(error);
      await route.abort("blockedbyclient");
    }
  });

  const firstResponse = await page.goto(task.startUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  const results = [];
  for (let index = 0; index < task.steps.length; index++) {
    const step = task.steps[index];
    try {
      let result;
      if (step.action === "navigate") {
        await assertPublicHttpUrl(step.url);
        const response = await page.goto(step.url, { waitUntil: "domcontentloaded", timeout: 45000 });
        result = { url: page.url(), title: await page.title(), httpStatus: response?.status() ?? null };
      } else if (step.action === "wait") {
        await page.locator(step.selector).first().waitFor({ state: "visible", timeout: step.timeoutMs ?? 15000 });
        result = { selector: step.selector, visible: true };
      } else if (step.action === "extract_text") {
        const text = await page.locator(step.selector).first().innerText({ timeout: 15000 });
        result = { selector: step.selector, text: text.slice(0, step.maxChars ?? 4000) };
      } else if (step.action === "extract_links") {
        const locator = step.selector ? page.locator(step.selector).first().locator("a[href]") : page.locator("a[href]");
        const links = await locator.evaluateAll((nodes) => nodes.slice(0, 50).map((node) => ({
          text: (node.textContent ?? "").trim().slice(0, 300),
          href: (node).href
        })).filter((link) => /^https?:\/\//i.test(link.href)));
        result = { links: links.slice(0, step.limit ?? 20) };
      } else {
        await page.screenshot({ path: `${outputDir}/browser.png`, fullPage: true });
        result = { screenshot: "browser.png" };
      }
      results.push({ index, action: step.action, ok: true, result });
      if (blockedRequest) throw new Error(`A browser request was blocked: ${blockedRequest}`);
    } catch (error) {
      results.push({ index, action: step.action, ok: false, error: error instanceof Error ? error.message : String(error) });
      break;
    }
  }

  if (!results.some((item) => item.action === "screenshot" && item.ok)) {
    await page.screenshot({ path: `${outputDir}/browser.png`, fullPage: true });
  }
  const success = results.length === task.steps.length && results.every((item) => item.ok) && !blockedRequest;
  const report = {
    status: success ? "success" : "failed",
    requestedUrl: task.startUrl,
    finalUrl: page.url(),
    initialHttpStatus: firstResponse?.status() ?? null,
    title: await page.title(),
    results,
    screenshot: "browser.png",
    timestamp: new Date().toISOString()
  };
  await saveReport(report);
  if (!success) process.exitCode = 1;
} catch (error) {
  const report = { status: "failed", error: error instanceof Error ? error.message : String(error), timestamp: new Date().toISOString() };
  await saveReport(report);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
