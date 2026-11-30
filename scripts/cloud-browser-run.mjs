import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { chromium } from "playwright";
import { buildRunSummary } from "./report-summary.mjs";
import { assertPublicHttpUrl } from "./url-safety.mjs";
import { assertReadOnlyPublicRequest } from "./request-policy.mjs";
import { parseTaskJson } from "./task-schema.mjs";
import { sanitizeMetadataResult, sanitizeExtractedLinks } from "./metadata-safety.mjs";

const rawUrl = process.env.TARGET_URL ?? "https://example.com";
const rawTask = process.env.TASK_JSON ?? "";
const outputDir = process.env.ARTIFACT_DIR ?? "artifacts";
const runUrl = process.env.GITHUB_RUN_URL ?? "";

async function saveReport(report) {
  await writeFile(`${outputDir}/report.json`, JSON.stringify(report, null, 2));
  const summary = buildRunSummary(report, runUrl);
  await writeFile(`${outputDir}/summary.md`, summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  console.log(JSON.stringify(report, null, 2));
}

let browser;
let stage = "prepare-output";
await mkdir(outputDir, { recursive: true });

try {
  stage = "parse-task";
  console.log(`[cloud-browser] stage=${stage}`);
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

  stage = "validate-target";
  console.log(`[cloud-browser] stage=${stage} url=${task.startUrl}`);
  await assertPublicHttpUrl(task.startUrl);
  stage = "launch-chromium";
  console.log(`[cloud-browser] stage=${stage}`);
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
      await assertReadOnlyPublicRequest(request, assertPublicHttpUrl);
      // route.continue() only guards the first URL in a redirect chain. Fetch
      // without following redirects so an unchecked Location is never requested.
      const response = await route.fetch({ maxRedirects: 0 });
      const status = response.status();
      if (status >= 300 && status < 400 && status !== 304) {
        blockedRequest = `HTTP redirect blocked (status ${status})`;
        await route.abort("blockedbyclient");
        return;
      }
      await route.fulfill({ response });
    } catch (error) {
      blockedRequest = error instanceof Error ? error.message : String(error);
      await route.abort("blockedbyclient");
    }
  });

  stage = "navigate";
  console.log(`[cloud-browser] stage=${stage}`);
  const firstResponse = await page.goto(task.startUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  console.log(`[cloud-browser] navigation-status=${firstResponse?.status() ?? "no-response"} final-url=${page.url()}`);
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
      } else if (step.action === "extract_metadata") {
        result = await page.evaluate(() => {
          const meta = (name) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute("content")?.trim().slice(0, 1000) ?? null;
          const canonical = document.querySelector('link[rel="canonical"]')?.href ?? null;
          const headings = Array.from(document.querySelectorAll("h1, h2, h3")).slice(0, 20).map((node) => ({
            level: Number(node.tagName.slice(1)),
            text: (node.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 300)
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
  stage = "save-report";
  await saveReport(report);
  if (!success) process.exitCode = 1;
} catch (error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.error(`[cloud-browser] failed-stage=${stage} error=${message}`);
  const report = { status: "failed", stage, error: message, timestamp: new Date().toISOString() };
  try {
    await writeFile(`${outputDir}/report.json`, JSON.stringify(report, null, 2));
    await writeFile(`${outputDir}/summary.md`, `# Cloud Browser Agent\n\n- Status: failed\n- Stage: ${stage}\n- Error: ${message}\n`);
  } catch (reportError) {
    console.error(`[cloud-browser] report-write-failed=${reportError instanceof Error ? reportError.message : String(reportError)}`);
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
