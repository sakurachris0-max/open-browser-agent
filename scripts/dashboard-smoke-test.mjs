import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const html = await readFile(new URL("../mobile/index.html", import.meta.url), "utf8");
const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.route("https://api.github.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        workflow_runs: [
          {
            run_number: 12,
            run_attempt: 1,
            created_at: "2026-11-24T13:58:05Z",
            html_url: "https://github.com/sakurachris0-max/open-browser-agent/actions/runs/12",
            status: "completed",
            conclusion: "success"
          },
          {
            run_number: 11,
            run_attempt: 2,
            created_at: "2026-11-24T13:40:00Z",
            html_url: "https://github.com/sakurachris0-max/open-browser-agent/actions/runs/11",
            status: "completed",
            conclusion: "failure"
          }
        ]
      })
    });
  });

  await page.route("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/health", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ok: true, ready: true, service: "open-browser-agent-dispatch" })
    });
  });

  await page.setContent(html, { waitUntil: "load" });
  await page.locator(".run-item").nth(1).waitFor();
  await page.waitForFunction(() => document.querySelector("#connectGithub")?.disabled === false);

  assert.match(await page.locator("#authStatus").innerText(), /Noch nicht mit GitHub verbunden/i);
  assert.equal(await page.locator("#connectGithub").isDisabled(), false);
  assert.equal(await page.locator("#dispatchTask").isDisabled(), true);
  assert.equal(await page.getByRole("link", { name: /GitHub-Workflow öffnen/ }).isVisible(), true);
  assert.equal(await page.getByRole("link", { name: /Cloudflare-Einrichtung öffnen/ }).isVisible(), true);

  const runText = await page.locator("#runList").innerText();
  assert.match(runText, /Lauf #12 öffnen/);
  assert.match(runText, /Erfolgreich/);
  assert.match(runText, /Lauf #11 öffnen/);
  assert.match(runText, /Fehlgeschlagen/);

  const runLinks = await page.locator("#runList a").evaluateAll((links) => links.map((link) => link.href));
  assert.equal(runLinks.length, 2);
  assert.ok(runLinks.every((href) => new URL(href).hostname === "github.com"));

  await page.locator("#url").fill("https://example.org/path");
  await page.locator("#task").selectOption("metadata");
  await page.locator("#generate").click();
  const task = JSON.parse(await page.locator("#json").innerText());
  assert.equal(task.startUrl, "https://example.org/path");
  assert.deepEqual(task.steps, [
    { action: "extract_metadata" },
    { action: "screenshot" }
  ]);
  assert.equal(await page.locator("#copy").isEnabled(), true);

  await page.locator("#url").fill("javascript:alert(1)");
  await page.locator("#generate").click();
  assert.equal(await page.locator("#copy").isEnabled(), false);
  assert.match(await page.locator("#json").innerText(), /Nur HTTP\/HTTPS-URLs/);

  
  const offlinePage = await browser.newPage();
  await offlinePage.route("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/health", async (route) => {
    await route.abort("failed");
  });
  await offlinePage.setContent(html, { waitUntil: "load" });
  await offlinePage.waitForFunction(() => document.querySelector("#authStatus")?.textContent.includes("nicht erreichbar"));
  assert.equal(await offlinePage.locator("#connectGithub").isDisabled(), true);
  assert.equal(await offlinePage.locator("#dispatchTask").isDisabled(), true);
  assert.match(await offlinePage.locator("#authStatus").innerText(), /manuelle GitHub-Start bleibt verfügbar/i);
  await offlinePage.close();

  const staleWorkerPage = await browser.newPage();
  await staleWorkerPage.route("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/health", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ok: true, service: "open-browser-agent-dispatch" })
    });
  });
  await staleWorkerPage.setContent(html, { waitUntil: "load" });
  await staleWorkerPage.waitForFunction(() => document.querySelector("#authStatus")?.textContent.includes("nicht erreichbar"));
  assert.equal(await staleWorkerPage.locator("#connectGithub").isDisabled(), true);
  assert.equal(await staleWorkerPage.locator("#dispatchTask").isDisabled(), true);
  await staleWorkerPage.close();

  const dispatchPage = await browser.newPage();
  await dispatchPage.route("https://sakurachris0-max.github.io/open-browser-agent/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  await dispatchPage.route("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/health", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "https://sakurachris0-max.github.io" },
      body: JSON.stringify({ ok: true, ready: true, service: "open-browser-agent-dispatch" })
    });
  });
  let dispatchedBody = null;
  await dispatchPage.route("https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/api/dispatch", async (route) => {
    dispatchedBody = JSON.parse(route.request().postData() ?? "{}");
    assert.equal(route.request().headers()["authorization"], "Bearer smoke-test-session");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "https://sakurachris0-max.github.io" },
      body: JSON.stringify({
        ok: true,
        runsUrl: "https://github.com/sakurachris0-max/open-browser-agent/actions"
      })
    });
  });
  await dispatchPage.goto("https://sakurachris0-max.github.io/open-browser-agent/#session=smoke-test-session");
  await dispatchPage.waitForFunction(() => document.querySelector("#dispatchTask")?.disabled === false);
  assert.match(await dispatchPage.locator("#authStatus").innerText(), /GitHub-Verbindung aktiv/i);
  await dispatchPage.locator("#url").fill("https://example.org/direct-dispatch");
  await dispatchPage.locator("#task").selectOption("screenshot");
  await dispatchPage.locator("#generate").click();
  await dispatchPage.locator("#dispatchTask").click();
  await dispatchPage.waitForFunction(() => document.querySelector("#dispatchStatus")?.textContent.includes("GitHub hat den Auftrag angenommen"));
  assert.equal(dispatchedBody.task_json ? JSON.parse(dispatchedBody.task_json).startUrl : null, "https://example.org/direct-dispatch");
  assert.match(await dispatchPage.locator("#dispatchStatus").innerText(), /GitHub hat den Auftrag angenommen/i);

  let bridgeSessionBody = null;
  let bridgePreflightSeen = false;
  await dispatchPage.route("http://127.0.0.1:8765/**", async (route) => {
    if (route.request().method() === "OPTIONS") {
      bridgePreflightSeen = true;
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "https://sakurachris0-max.github.io",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "Authorization, Content-Type",
          "access-control-allow-private-network": "true"
        }
      });
      return;
    }
    bridgeSessionBody = JSON.parse(route.request().postData() ?? "{}");
    assert.equal(route.request().headers()["authorization"], "Bearer bridge-smoke-token");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "access-control-allow-origin": "https://sakurachris0-max.github.io",
        "access-control-allow-private-network": "true"
      },
      body: JSON.stringify({ ok: true, expiresInSeconds: 600 })
    });
  });
  await dispatchPage.locator("#bridgeToken").fill("bridge-smoke-token");
  await dispatchPage.locator("#transferSession").click();
  await dispatchPage.waitForFunction(() => document.querySelector("#bridgeStatus")?.textContent.includes("Übertragen."));
  assert.equal(bridgeSessionBody?.session, "smoke-test-session");
  assert.equal(await dispatchPage.locator("#bridgeToken").inputValue(), "bridge-smoke-token");
  await dispatchPage.close();

  assert.deepEqual(errors, []);
  console.log("Mobile dashboard smoke test passed: backend health gating, offline fallback, OAuth session handoff, authenticated Android Bridge transfer, direct dispatch, run history, JSON generation and URL validation.");
} finally {
  await browser.close();
}
