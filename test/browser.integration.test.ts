import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";

test("Chromium browser smoke test: navigate, fill, click, inspect and screenshot", async () => {
  const html = `<!doctype html>
    <html lang="en">
      <head><title>OBA Browser Smoke Test</title></head>
      <body>
        <main>
          <h1>Browser agent test page</h1>
          <label for="name">Name</label>
          <input id="name" />
          <button id="submit" type="button">Submit</button>
          <p id="result" aria-live="polite">Waiting</p>
          <a href="/next">Next page</a>
        </main>
        <script>
          document.querySelector("#submit").addEventListener("click", () => {
            document.querySelector("#result").textContent =
              "Hello, " + document.querySelector("#name").value;
          });
        </script>
      </body>
    </html>`;

  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/`;

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    assert.equal(await page.title(), "OBA Browser Smoke Test");

    await page.locator("#name").fill("Chris");
    await page.locator("#submit").click();
    await page.locator("#result").waitFor({ state: "visible" });
    assert.equal(await page.locator("#result").innerText(), "Hello, Chris");

    const links = await page.locator("a[href]").evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLAnchorElement).href)
    );
    assert.equal(links.length, 1);
    assert.equal(new URL(links[0]!).pathname, "/next");

    const accessibility = await page.locator("body").ariaSnapshot();
    assert.match(accessibility, /Browser agent test page/);
    const screenshot = await page.screenshot({ type: "png" });
    assert.ok(screenshot.length > 100);
    assert.equal(screenshot.subarray(1, 4).toString(), "PNG");
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    );
  }
});
