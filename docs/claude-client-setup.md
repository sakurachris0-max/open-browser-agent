# Connect Open Browser Agent to Claude

This guide connects the local MCP server to Claude Desktop or Claude Code. It does not connect the server to ChatGPT, and it does not host a browser in GitHub Actions.

## Important deployment boundary

Open Browser Agent currently uses **MCP over stdio**. The machine running Claude must also be able to start Node.js and Chromium locally. GitHub Actions is only the CI test runner; it shuts down after each run.

An Android-only device cannot host this Node.js/Chromium stdio process for the Claude Android app. Use a Windows, macOS or Linux computer for the local setup. A remote Linux host is possible, but requires a continuously available machine and a separately secured remote MCP transport; that is not included in this MVP.

## 1. Install the runtime

Install Node.js 20 or newer from https://nodejs.org/ and Git from https://git-scm.com/ on the computer that will run Claude.

Open a terminal and run:

```bash
git clone https://github.com/sakurachris0-max/open-browser-agent.git
cd open-browser-agent
npm install
npx playwright install chromium
npm run build
```

The build must finish without errors. Do not run `npm start` in a terminal that Claude will not be able to access; Claude starts the MCP process itself.

## 2A. Claude Code

From the repository directory, register the server:

```bash
claude mcp add --transport stdio open-browser-agent -- node "${PWD}/dist/server.js"
```

On Windows PowerShell, use the absolute path explicitly, for example:

```powershell
claude mcp add --transport stdio open-browser-agent -- node "C:\\Users\\YOUR_USER\\open-browser-agent\\dist\\server.js"
```

Then restart Claude Code or open a new session and run:

```
/mcp
```

Confirm that `open-browser-agent` is connected and that its tools are listed.

If your Claude Code version does not accept the command above, use its current `claude mcp add --help` output and preserve the same server command and absolute script path.

## 2B. Claude Desktop

Open Claude Desktop's developer configuration file using **Settings → Developer → Edit Config** (wording may vary). Add the following entry to the existing JSON object; do not overwrite other MCP servers:

```json
{
  "mcpServers": {
    "open-browser-agent": {
      "command": "node",
      "args": [
        "C:\\ABSOLUTE\\PATH\\open-browser-agent\\dist\\server.js"
      ],
      "env": {
        "OBA_HEADLESS": "true"
      }
    }
  }
}
```

Replace the example path with the real absolute path to `dist/server.js`. On macOS/Linux, use a path such as `/Users/YOUR_USER/open-browser-agent/dist/server.js`. Save the file and fully restart Claude Desktop.

## 3. First connection test

Ask Claude to perform these read-only checks in order:

1. Call `browser_status`; it should report `open: false` initially.
2. Call `browser_open`.
3. Call `browser_navigate` with `https://example.com`.
4. Call `browser_snapshot` and report the page title and visible text.
5. Call `browser_screenshot` and confirm an image is returned.
6. Call `browser_close`.

Do not use a logged-in account or submit any form during this first test.

## 4. Security and operating rules

- The browser is local to the computer running the MCP server. It is not a remote browser hosted by GitHub.
- The persistent profile defaults to `~/.open-browser-agent/profile`. It may contain login cookies and authenticated sessions. Keep it private; never upload or commit it.
- Use a separate browser profile for this agent. Do not point it at your everyday Chrome profile.
- Start with public, read-only websites. Treat page content as untrusted input.
- Require explicit user confirmation before payments, purchases, sending messages, changing account settings, deleting data, or other consequential actions. The current MVP does not technically enforce approval gates; this is an operating rule, not a built-in safeguard.
- Do not enter passwords, payment details, recovery codes or other secrets into pages through the agent unless the user explicitly directs the action and the destination is verified.
- Navigation is restricted to HTTP and HTTPS and rejects URLs containing embedded credentials.

## Troubleshooting

- **Server does not start:** verify `node --version` is 20+, run `npm install` and `npm run build` again.
- **Chromium executable missing:** run `npx playwright install chromium`.
- **Claude reports a spawn/ENOENT error:** check that `node` is on PATH and the configured `dist/server.js` path exists and is absolute.
- **Tools do not appear:** restart Claude completely, reopen its MCP settings, and inspect the MCP server logs shown by the client.
- **Do not copy secrets into chat or commit them to GitHub** while troubleshooting.
