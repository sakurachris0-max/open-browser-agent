import { mkdir, writeFile, appendFile } from "node:fs/promises";

const apiKey = process.env.TINYFISH_API_KEY ?? "";
const rawUrl = process.env.TINYFISH_TARGET_URL ?? "";
const goal = process.env.TINYFISH_GOAL ?? "";
const outputDir = process.env.ARTIFACT_DIR ?? "artifacts";
const runUrl = process.env.GITHUB_RUN_URL ?? "";
const endpoint = "https://agent.tinyfish.ai/v1/automation/run-sse";
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

function validateInput() {
  if (!apiKey.trim()) throw new Error("Missing GitHub Actions secret TINYFISH_API_KEY. Add it under Settings → Secrets and variables → Actions.");
  if (!rawUrl || rawUrl.length > 2048) throw new Error("TINYFISH_TARGET_URL is required and must be at most 2,048 characters.");
  const url = new URL(rawUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Target must be an HTTP(S) URL without embedded credentials.");
  }
  if (!goal.trim() || goal.length > 6000) throw new Error("TINYFISH_GOAL is required and must be at most 6,000 characters.");
  return url.href;
}

function parseSse(raw) {
  const events = [];
  let current = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line === "") {
      if (current.length) events.push(current.join("\n"));
      current = [];
    } else if (line.startsWith("data:")) {
      current.push(line.slice(5).replace(/^ /, ""));
    }
  }
  if (current.length) events.push(current.join("\n"));
  return events.map((data) => {
    if (data === "[DONE]") return { done: true };
    try { return JSON.parse(data); } catch { return { data }; }
  });
}

await mkdir(outputDir, { recursive: true });
const targetUrl = validateInput();
const safeGoal = [
  "Perform read-only research and information extraction only.",
  "Do not log in, create accounts, submit forms, send messages, make purchases, change account settings, upload files, delete data, or accept contractual terms.",
  "If the task requires any such action, stop and report that it needs a separate human-approved workflow.",
  "Return concise findings with source URLs and clearly distinguish facts from uncertainty.",
  "",
  "User task:",
  goal.trim()
].join("\n");

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 240_000);
let response;
try {
  response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "X-API-Key": apiKey,
      "Content-Type": "application/json",
      "Accept": "text/event-stream"
    },
    body: JSON.stringify({ url: targetUrl, goal: safeGoal }),
    signal: controller.signal
  });
} catch (error) {
  clearTimeout(timeout);
  throw new Error(error?.name === "AbortError" ? "TinyFish request timed out after four minutes." : "Could not connect to TinyFish API. Check the endpoint and network.");
}

if (!response.ok) {
  const detail = (await response.text()).slice(0, 1200);
  clearTimeout(timeout);
  throw new Error(`TinyFish API returned HTTP ${response.status}: ${detail || "No error details"}`);
}

let raw = "";
try {
  if (!response.body) throw new Error("TinyFish returned an empty response stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    raw += decoder.decode(value, { stream: true });
    if (Buffer.byteLength(raw, "utf8") > MAX_OUTPUT_BYTES) {
      await reader.cancel();
      throw new Error("TinyFish response exceeded the 4 MB safety limit.");
    }
  }
  raw += decoder.decode();
} finally {
  clearTimeout(timeout);
}

const events = parseSse(raw);
const result = {
  provider: "TinyFish Agent API",
  endpoint,
  targetUrl,
  status: "completed",
  eventCount: events.length,
  events,
  completedAt: new Date().toISOString()
};
await writeFile(`${outputDir}/tinyfish-result.json`, JSON.stringify(result, null, 2));
await writeFile(`${outputDir}/tinyfish-stream.txt`, raw);
const summary = [
  "# TinyFish Agent run",
  "",
  "- Status: completed",
  `- Target: ${targetUrl}`,
  `- Stream events: ${events.length}`,
  "- Full provider response: downloadable workflow artifact",
  "",
  "This workflow is intended for read-only research. The natural-language safety instruction is not a technical guarantee; do not use it for authenticated or consequential actions.",
  runUrl ? `- Workflow run: ${runUrl}` : ""
].filter(Boolean).join("\n");
await writeFile(`${outputDir}/summary.md`, summary);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
console.log(`TinyFish request completed. Events received: ${events.length}. Response saved as a workflow artifact.`);
