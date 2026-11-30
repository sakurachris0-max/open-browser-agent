import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, rm } from "node:fs/promises";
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
        <a href="/next">Next page</a>
        <a href="javascript:alert(1)">Unsafe scheme</a>
        <a href="https://user:secret@example.com/">Credential URL</a>
        <a href="https://example.com/${"x".repeat(2100)}">Oversized URL</a>
        <label for="message">Message</label>
        <input id="message" />
        <button id="send" type="button">Send</button>
        <p id="output" aria-live="polite">Idle</p>
        <button id="mutate" type="button">Try mutation</button>
        <p id="mutation-status">Not attempted</p>
        <p id="sw-status">Pending</p>
        <p id="ws-status">Pending</p>
        <script>
          if ("serviceWorker" in navigator) {
            navigator.serviceWorker.register("/sw.js")
              .then(() => document.querySelector("#sw-status").textContent = "Service worker registered")
              .catch(() => {
                document.querySelector("#sw-status").textContent = "Service worker blocked";
                document.querySelector("#sw-status").setAttribute("data-blocked", "true");
              });
          }
          const socket = new WebSocket("ws://" + location.host + "/ws");
          socket.addEventListener("close", () => {
            document.querySelector("#ws-status").textContent = "WebSocket blocked";
            document.querySelector("#ws-status").setAttribute("data-blocked", "true");
          });
          socket.addEventListener("error", () => {
            document.querySelector("#ws-status").textContent = "WebSocket blocked";
            document.querySelector("#ws-status").setAttribute("data-blocked", "true");
          });
          document.querySelector("#send").addEventListener("click", () => {
            document.querySelector("#output").textContent =
              "Received: " + document.querySelector("#message").value;
          });
          document.querySelector("#mutate").addEventListener("click", async () => {
            try {
              await fetch("/mutate", { method: "POST" });
              document.querySelector("#mutation-status").textContent = "Mutation sent";
            } catch {
              document.querySelector("#mutation-status").textContent = "Network blocked";
              document.querySelector("#mutation-status").setAttribute("data-blocked", "true");
            }
          });
        </script>
      </body>
    </html>`;

  let mutationRequests = 0;
  let redirectRequests = 0;
  let redirectLandingRequests = 0;
  let serviceWorkerScriptRequests = 0;
  let websocketUpgradeRequests = 0;
  const web = createServer((request, response) => {
    if (request.method === "POST") mutationRequests++;
    if (request.url === "/redirect-to-private") {
      redirectRequests++;
      response.writeHead(302, { location: `http://127.0.0.1:${request.socket.localPort}/private-landing` });
      response.end();
      return;
    }
    if (request.url === "/private-landing") {
      redirectLandingRequests++;
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("private landing must never be reached");
      return;
    }
    if (request.url === "/sw.js") {
      serviceWorkerScriptRequests++;
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end("self.addEventListener('fetch', () => {});");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(request.method === "POST" ? "mutation reached server" : html);
  });
  web.on("upgrade", (request, socket) => {
    websocketUpgradeRequests++;
    const key = request.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.destroy();
      return;
    }
    const accept = createHash("sha1")
      .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\\r\\n" +
      "Upgrade: websocket\\r\\n" +
      "Connection: Upgrade\\r\\n" +
      "Sec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n"
    );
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
  env.NODE_ENV = "test";
  env.OBA_TEST_ALLOW_LOOPBACK = "true";
  env.OBA_HEADLESS = "true";
  env.OBA_READ_ONLY = "true";
  env.OBA_ALLOW_INTERACTIONS = "true";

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
    for (const required of [
      "browser_open", "browser_navigate", "browser_snapshot", "browser_fill",
      "browser_click", "browser_links", "browser_screenshot", "browser_status",
      "browser_close", "browser_run_steps"
    ]) {
      assert.ok(names.includes(required), `Missing MCP tool: ${required}`);
    }

    const opened = await client.callTool({ name: "browser_open", arguments: {} });
    assert.notEqual(opened.isError, true);
    const openedText = opened.content.filter((part) => part.type === "text").map((part) => part.text).join("\\n");
    assert.doesNotMatch(openedText, /profileDir|oba-mcp-profile-/i, "Browser open must not disclose the persistent profile path");
    const profileStat = await lstat(profileDir);
    if (process.platform !== "win32") assert.equal(profileStat.mode & 0o777, 0o700, "Persistent profile must be owner-only");
    const navigated = await client.callTool({ name: "browser_navigate", arguments: { url: targetUrl } });
    assert.notEqual(navigated.isError, true);

    const filled = await client.callTool({
      name: "browser_fill", arguments: { selector: "#message", value: "protocol verified" }
    });
    assert.notEqual(filled.isError, true);
    const clicked = await client.callTool({ name: "browser_click", arguments: { selector: "#send" } });
    assert.notEqual(clicked.isError, true);

    const snapshot = await client.callTool({ name: "browser_snapshot", arguments: {} });
    const snapshotText = snapshot.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(snapshotText, /Received: protocol verified/);
    const wsWait = await client.callTool({ name: "browser_wait", arguments: { selector: '#ws-status[data-blocked="true"]' } });
    assert.notEqual(wsWait.isError, true);
    assert.equal(serviceWorkerScriptRequests, 0, "Service Worker scripts must never reach the HTTP server when serviceWorkers are blocked");
    assert.equal(websocketUpgradeRequests, 0, "Blocked WebSockets must never reach the HTTP server upgrade handler");

    const links = await client.callTool({ name: "browser_links", arguments: {} });
    const linksText = links.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(linksText, /\/next/);
    assert.doesNotMatch(linksText, /javascript:|user:secret|Oversized URL/);
    const parsedLinks = JSON.parse(linksText);
    assert.ok(parsedLinks.every((link: { text: string; href: string }) =>
      link.text.length <= 300 && link.href.length <= 2000 &&
      ["http:", "https:"].includes(new URL(link.href).protocol)
    ));

    const screenshot = await client.callTool({ name: "browser_screenshot", arguments: {} });
    assert.ok(screenshot.content.some((part) => part.type === "image"), "MCP screenshot must return an image");

    const workflow = await client.callTool({
      name: "browser_run_steps",
      arguments: {
        steps: [
          { action: "navigate", url: targetUrl },
          { action: "fill", selector: "#message", value: "workflow verified" },
          { action: "click", selector: "#send" },
          { action: "snapshot", maxChars: 5000 }
        ]
      }
    });
    assert.notEqual(workflow.isError, true);
    const workflowText = workflow.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(workflowText, /"status":"completed"/);
    assert.match(workflowText, /Received: workflow verified/);

    const invalidWorkflow = await client.callTool({
      name: "browser_run_steps",
      arguments: { steps: [{ action: "snapshot", unexpectedOverride: true }] }
    });
    assert.equal(invalidWorkflow.isError, true, "Unknown workflow-step fields must be rejected");

    const mutationClick = await client.callTool({ name: "browser_click", arguments: { selector: "#mutate" } });
    assert.notEqual(mutationClick.isError, true);
    const mutationWait = await client.callTool({ name: "browser_wait", arguments: { selector: '#mutation-status[data-blocked="true"]' } });
    assert.notEqual(mutationWait.isError, true);
    const mutationSnapshot = await client.callTool({ name: "browser_snapshot", arguments: {} });
    const mutationText = mutationSnapshot.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(mutationText, /Network blocked/);
    assert.equal(mutationRequests, 0, "Read-only mode must block POST before it reaches the server");

    const status = await client.callTool({ name: "browser_status", arguments: {} });
    const statusText = status.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\\n");
    assert.match(statusText, /"open":true/);
    assert.doesNotMatch(statusText, /profileDir|oba-mcp-profile-/i, "Browser status must not disclose the persistent profile path");

    // Keep the intentionally aborted navigation last: a failed top-level navigation
    // leaves Chromium's current document in an error state and should not affect
    // unrelated integration assertions above.
    const redirectAttempt = await client.callTool({
      name: "browser_navigate", arguments: { url: targetUrl + "redirect-to-private" }
    });
    assert.equal(redirectAttempt.isError, true, "A 3xx redirect to a private address must be blocked");
    assert.equal(redirectRequests, 1, "The public redirect endpoint should be requested exactly once");
    assert.equal(redirectLandingRequests, 0, "Chromium must not follow the redirect to a private loopback destination");

    const closed = await client.callTool({ name: "browser_close", arguments: {} });
    assert.notEqual(closed.isError, true);
  } finally {
    await client.close().catch(() => undefined);
    await rm(profileDir, { recursive: true, force: true });
    await new Promise<void>((resolve, reject) =>
      web.close((error) => error ? reject(error) : resolve())
    );
  }
});
