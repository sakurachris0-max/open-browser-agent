import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("MCP stdio integration: discover tools and control Chromium end-to-end", async () => {
  const html = `<!doctype html>
    <html lang="en">
      <head><title>OBA MCP Integration</title></head>
      <body>
        <h1>MCP browser control works</h1>
        <label for="message">Message</label>
        <input id="message" />
        <button id="send" type="button">Send</button>
        <p id="output" aria-live="polite">Idle</p>
        <script>
          document.querySelector("#send").addEventListener("click", () => {
            document.querySelector("#output").textContent =
              "Received: " + document.querySelector("#message").value;
          });
        </script>
      </body>
    </html>`;

  const web = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
  const address = web.address();
  assert.ok(address && typeof address === "object");
  const targetUrl = `http://127.0.0.1:${address.port}/`;
  const profileDir = await mkdtemp(path.join(tmpdir(), "oba-mcp-profile-"));

  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
  env.OBA_PROFILE_DIR = profileDir;
  env.OBA_HEADLESS = "true";

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/server.ts"],
    env
  });
  const client = new Client({ name: "oba-mcp-integration-test", version: "1.0.0" });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name);
    for (const required of ["browser_open", "browser_navigate", "browser_snapshot", "browser_fill", "browser_click", "browser_links", "browser_status", "browser_close"]) {
      assert.ok(names.includes(required), `Missing MCP tool: ${required}`);
    }

    const opened = await client.callTool({ name: "browser_open", arguments: {} });
    assert.equal(opened.isError, undefined);
    const navigated = await client.callTool({ name: "browser_navigate", arguments: { url: targetUrl } });
    assert.equal(navigated.isError, undefined);

    const filled = await client.callTool({ name: "browser_fill", arguments: { selector: "#message", value: "protocol verified" } });
    assert.equal(filled.isError, undefined);
    const clicked = await client.callTool({ name: "browser_click", arguments: { selector: "#send" } });
    assert.equal(clicked.isError, undefined);

    const snapshot = await client.callTool({ name: "browser_snapshot", arguments: {} });
    const snapshotText = snapshot.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(snapshotText, /Received: protocol verified/);

    const links = await client.callTool({ name: "browser_links", arguments: {} });
    assert.equal(links.isError, undefined);

    const status = await client.callTool({ name: "browser_status", arguments: {} });
    const statusText = status.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(statusText, /"open":true/);

    const closed = await client.callTool({ name: "browser_close", arguments: {} });
    assert.equal(closed.isError, undefined);
  } finally {
    await client.close().catch(() => undefined);
    await rm(profileDir, { recursive: true, force: true });
    await new Promise<void>((resolve, reject) =>
      web.close((error) => error ? reject(error) : resolve())
    );
  }
});
