import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { chromium } from "playwright";
import { buildRunSummary } from "./report-summary.mjs";
import { assertPublicHttpUrl } from "./url-safety.mjs";
import { assertReadOnlyPublicRequest } from "./request-policy.mjs";
import { parseTaskJson } from "./task-schema.mjs";
import { sanitizeMetadataResult, sanitizeExtractedLinks } from "./metadata-safety.mjs";
import { createRunId, buildTiming } from "./run-observability.mjs";
import { createCancellationController, createProgressReporter } from "./run-control.mjs";

const rawUrl = process.env.TARGET_URL ?? "https://example.com";
const rawTask = process.env.TASK_JSON ?? "";
const outputDir = process.env.ARTIFACT_DIR ?? "artifacts";
const runUrl = process.env.GITHUB_RUN_URL ?? "";
const runId = createRunId();
const runStartedAt = Date.now();
const cancellation = createCancellationController();
const progress = createProgressReporter((event) => console.log(JSON.stringify({ progress: event })));
const handleCancellationSignal = () => {
  cancellation.cancel();
  progress({ type: "cancellation_requested" });
  if (browser) void browser.close().catch(() => {});
};
process.once("SIGINT", handleCancellationSignal);
process.once("SIGTERM", handleCancellationSignal);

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
    task = parseTaskJson(rawTask);
  } else {
    task = {
      startUrl: rawUrl,
      steps: [
        { action: "extract_text", selector: "body", maxChars: 8000 },
        { action: "extract_links", limit: 30 }
      ]
    };
  }

  cancellation.throwIfCancelled();
  progress({ type: "task_started", totalSteps: task.steps.length });
  await assertPublicHttpUrl(task.startUrl);
  browser = await chromium.launch({ headless: true });
  cancellation.throwIfCancelled();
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
      await assertReadOnlyPublicRequest(request, assertPublicHttpUrl);
      await route.continue();
    } catch (error) {
      blockedRequest = error instanceof Error ? error.message : String(error);
      await route.abort("blockedbyclient");
    }
  });

  cancellation.throwIfCancelled();
  const firstResponse = await page.goto(task.startUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  cancellation.throwIfCancelled();
  const results = [];
  for (let index = 0; index < task.steps.length; index++) {
    const step = task.steps[index];
    const stepStartedAt = Date.now();
    progress({ type: "step_started", stepIndex: index, totalSteps: task.steps.length, action: step.action });
    try {
      cancellation.throwIfCancelled();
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
      } else if (step.action === "extract_metadata") {
        result = await page.evaluate(() => {
          const meta = (name) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute("content")?.trim().slice(0, 1000) ?? null;
          const canonical = document.querySelector('link[rel="canonical"]')?.href ?? null;
          const headings = Array.from(document.querySelectorAll("h1, h2, h3")).slice(0, 20).map((node) => ({
            level: Number(node.tagName.slice(1)),
            text: (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300)
          })).filter((heading) => heading.text);
          return {
            title: document.title.slice(0, 500),
            description: meta("description"),
            openGraphTitle: meta("og:title"),
            openGraphDescription: meta("og:description"),
            canonical,
            headings
          };
        });
        result = sanitizeMetadataResult(result);
      } else if (step.action === "extract_links") {
        const locator = step.selector ? page.locator(step.selector).first().locator("a[href]") : page.locator("a[href]");
        const links = await locator.evaluateAll((nodes) => nodes.slice(0, 50).map((node) => ({
          text: (node.textContent ?? "").trim().slice(0, 300),
          href: node.href.length <= 2000 ? node.href : ""
        })));
        result = { links: sanitizeExtractedLinks(links, step.limit ?? 20) };
      } else {
        await page.screenshot({ path: `${outputDir}/browser.png`, fullPage: true });
        result = { screenshot: "browser.png" };
      }
      cancellation.throwIfCancelled();
      if (blockedRequest) throw new Error(`A browser request was blocked: ${blockedRequest}`);
      results.push({ index, action: step.action, ok: true, ...buildTiming(stepStartedAt, Date.now()), result });
      progress({ type: "step_completed", stepIndex: index, totalSteps: task.steps.length, action: step.action });
    } catch (error) {
      const wasCancelled = cancellation.isCancelled();
      results.push({
        index, action: step.action, ok: false, status: wasCancelled ? "cancelled" : "failed",
        ...buildTiming(stepStartedAt, Date.now()),
        error: wasCancelled ? "Run cancelled by SIGINT or SIGTERM." : error instanceof Error ? error.message : String(error)
      });
      progress({ type: wasCancelled ? "step_cancelled" : "step_failed", stepIndex: index, totalSteps: task.steps.length, action: step.action });
      break;
    }
  }

  if (!cancellation.isCancelled() && !results.some((item) => item.action === "screenshot" && item.ok)) {
    await page.screenshot({ path: `${outputDir}/browser.png`, fullPage: true });
  }
  const success = results.length === task.steps.length && results.every((item) => item.ok) && !blockedRequest && !cancellation.isCancelled();
  const report = {
    runId,
    ...buildTiming(runStartedAt, Date.now()),
    status: cancellation.isCancelled() ? "cancelled" : success ? "success" : "failed",
    requestedUrl: task.startUrl,
    finalUrl: page.url(),
    initialHttpStatus: firstResponse?.status() ?? null,
    title: await page.title(),
    results,
    screenshot: "browser.png",
    timestamp: new Date().toISOString()
  };
  await saveReport(report);
  progress({ type: cancellation.isCancelled() ? "task_cancelled" : success ? "task_completed" : "task_failed", totalSteps: task.steps.length });
  if (!success) process.exitCode = 1;
} catch (error) {
  const cancelled = cancellation.isCancelled();
  const report = {
    runId, ...buildTiming(runStartedAt, Date.now()), status: cancelled ? "cancelled" : "failed",
    error: cancelled ? "Run cancelled by SIGINT or SIGTERM." : error instanceof Error ? error.message : String(error),
    timestamp: new Date().toISOString()
  };
  await saveReport(report);
  progress({ type: cancelled ? "task_cancelled" : "task_failed" });
  process.exitCode = 1;
} finally {
  process.removeListener("SIGINT", handleCancellationSignal);
  process.removeListener("SIGTERM", handleCancellationSignal);
  if (browser) await browser.close();
}
