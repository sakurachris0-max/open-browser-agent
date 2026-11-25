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

  await page.setContent(html, { waitUntil: "load" });
  await page.locator(".run-item").nth(1).waitFor();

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

  assert.deepEqual(errors, []);
  console.log("Mobile dashboard smoke test passed: configured dispatch backend, login enabled, dispatch locked until session, manual fallback, JSON generation, URL validation and stale-payload clearing.");
} finally {
  await browser.close();
}
