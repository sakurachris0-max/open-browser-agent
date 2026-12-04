# Open Browser Agent

An independent, self-hostable browser automation service built on Playwright and the Model Context Protocol (MCP). It provides a local persistent Chromium session and composable tools to navigate, inspect and interact with web pages.

This is an original implementation. It is not affiliated with TinyFish and does not copy TinyFish's proprietary hosted service.

## Current status

**Early MVP — local browser control.** The first version exposes browser lifecycle, navigation, page snapshots, CSS-selector interaction, waits, link extraction and screenshots. It does not yet provide a hosted browser fleet, search API, CAPTCHA solving, stealth/evasion or a self-directed LLM planner. The connected assistant supplies the reasoning loop by calling MCP tools.

## Requirements

- Node.js 20+
- npm
- Chromium installed by Playwright
- An MCP-compatible client

## Install

```bash
git clone https://github.com/sakurachris0-max/open-browser-agent.git
cd open-browser-agent
npm install
npx playwright install chromium
npm run build
```

## Run

```bash
npm start
```

The server communicates over MCP stdio. Add it to your MCP client with the absolute path to the built entry point:

```json
{
  "mcpServers": {
    "open-browser-agent": {
      "command": "node",
      "args": ["/absolute/path/to/open-browser-agent/dist/server.js"]
    }
  }
}
```

For detailed Claude Desktop and Claude Code instructions, see [docs/claude-client-setup.md](docs/claude-client-setup.md).

For the free Windows setup using Goose Desktop, Ollama and a local NVIDIA GPU, see [docs/goose-ollama-windows-setup.md](docs/goose-ollama-windows-setup.md).

For development, run `npm run dev`.

## Available MCP tools

| Tool | Purpose |
|---|---|
| `browser_open` | Start or reconnect to the persistent browser profile |
| `browser_navigate` | Navigate to an HTTP(S) URL |
| `browser_snapshot` | Read title, URL and visible page text |
| `browser_accessibility_snapshot` | Read the accessibility tree for semantic page understanding |
| `browser_click` | Click the first CSS selector match using a one-time action permit |
| `browser_fill` | Fill a form control using a one-time action permit |
| `browser_wait` | Wait for a selector to become visible |
| `browser_links` | Extract up to 200 HTTP(S) links with bounded text and URL lengths; credential-bearing and unsafe schemes are discarded |
| `browser_screenshot` | Return a viewport screenshot |
| `browser_run_steps` | Execute up to 25 ordered actions with a per-step result trace; click/fill steps require individual action permits |
| `browser_status` | Inspect session status |
| `browser_approve_action` | Request a native Android confirmation only; does not execute the action |
| `browser_native_action` | Verify foreground Chrome, request one-time Android confirmation, then execute one exact Accessibility target |
| `cloud_browser_dispatch` | Dispatch a validated read-only task through the pinned Cloudflare Worker |
| `cloud_browser_runs` | List recent cloud workflow runs through the authenticated Worker |
| `browser_close` | Close browser while retaining its profile |

## Configuration

- `OBA_PROFILE_DIR`: persistent browser profile directory. Defaults to `~/.open-browser-agent/profile`.
- `OBA_HEADLESS`: set to `false` to show the browser window where a display is available. Defaults to headless.
- `OBA_READ_ONLY`: set to `true` to block browser requests other than GET/HEAD. Defaults to `false` for backward compatibility. This is a network guard, not a complete approval system: GET requests and page-local clicks can still have side effects.
- `OBA_ALLOW_INTERACTIONS`: set to `true` to enable interaction tools. Defaults to `false`. The Android-specific `browser_native_action` tool accepts one exact Accessibility target (`viewId`, `text` or `contentDescription`), verifies that Chrome is foreground and its HTTP(S) origin is explicit, and obtains a browser-session id issued by the Android Bridge (not the unrelated Playwright session). The approval screen shows the exact action, target, website and fill value. After approval, the Bridge returns to Chrome; only then does it re-check the foreground package, origin, device-issued browser-session id, action, target and fill value, resolve exactly one visible target in a bounded Accessibility-tree scan, and execute one click or text replacement. Missing, ambiguous, disabled, non-editable, stale or mismatched targets fail closed. The action and fill value are not returned in execution results or logs. This requires `OBA_ANDROID_BRIDGE_TOKEN`, Bridge notification permission, an active Accessibility service and the user's tap on **Einmalig freigeben**. The separate `browser_approve_action` tool is approval-only; it does not execute an action.


- `OBA_CLOUD_DISPATCH_ENABLED`: set to `true` to enable the optional MCP cloud-dispatch tools. Defaults to disabled.
- `OBA_ANDROID_BRIDGE_TOKEN`: preferred on Android; the local MCP process uses this Bridge bearer token to retrieve the encrypted OAuth session from `127.0.0.1:8765` at request time.
- `OBA_CLOUD_SESSION`: optional direct session override for controlled environments; never store it in source control or logs.
- `OBA_CLOUD_DISPATCH_URL`: optional override accepted only when it exactly matches the pinned Worker host; arbitrary hosts are rejected.

Only HTTP and HTTPS navigation is accepted. URLs with embedded credentials are rejected. Browser profiles contain login cookies and other sensitive session data; keep the profile directory private and never commit it. The local MCP browser is not a network sandbox: it can reach localhost, private LAN services and any sites available to the machine, and its click/fill tools require `OBA_ALLOW_INTERACTIONS=true`, a live authenticated Android Bridge and a separate native confirmation for every action. GET requests and page scripts can still have side effects even when `OBA_READ_ONLY=true`. Connect it only to a trusted assistant/client and use trusted tasks. Do not expose the stdio server through an unauthenticated network bridge.


## Android Bridge topology and native browser actions

The Android Bridge listens on `127.0.0.1:8765` only. The MCP process must therefore run on the same Android device; from a PC, `127.0.0.1` refers to that PC, not the phone. No remote tunnel is configured. The local Playwright browser path is not supported on Android/Termux in the current setup.

For Android/Termux, use the separate Playwright-free MCP entry point after installing dependencies and building:

```bash
npm install
npm run build
OBA_ALLOW_INTERACTIONS=true OBA_ANDROID_BRIDGE_TOKEN="YOUR_LOCAL_BRIDGE_TOKEN" npm run start:android
```

Configure your MCP client to launch `node /absolute/path/to/open-browser-agent/dist/native-server.js` on the same Android device. The native entry point does not import Playwright, so it avoids Playwright's unsupported Android browser-launch path. Keep the Bridge token private; do not put it in source control or screenshots. The Android Bridge must already be running on `127.0.0.1:8765`. The current side-by-side debug variant uses package id `de.abnehmenohnequatsch.bridge.debug.native`, so it can be installed without replacing the earlier `de.abnehmenohnequatsch.bridge.debug` app. CI persists its debug signing key so subsequent builds of this variant remain update-compatible.

For Android, use `browser_native_action`: it targets the foreground Chrome Accessibility tree directly and does not launch Playwright. It supports only one exact, visible target selected by `viewId`, exact text, or exact content description. The tree scan is bounded to 600 nodes and 20 levels; if the scan is truncated, the action is rejected rather than guessing. The Bridge never returns page text or target values in its execution response. Chrome must expose a verified HTTP(S) origin and a Bridge-issued foreground session id; if either is unavailable or changes before execution, the action is rejected. Each action requires a fresh native confirmation and is consumed once. This is an initial native execution path, not a general-purpose DOM automation engine: CSS selectors, XPath, coordinates, multi-step workflows and arbitrary browser scripting are not supported by this Android tool.

## Mobile control dashboard

A static, mobile-first dashboard is available at `mobile/index.html`. It prepares validated read-only task JSON, shows recent workflow runs, supports direct GitHub Actions dispatch, and can transfer the short-lived encrypted OAuth session to the authenticated local Android Bridge for MCP use. and optional one-tap dispatch. The direct dispatch button is enabled only after the configured Cloudflare Worker returns a valid health response and a short-lived GitHub App session is established. If the Worker is unavailable or not configured, the dashboard keeps the manual GitHub workflow available and disables direct dispatch. The page stores no GitHub token or long-lived session.

Deployment uses `.github/workflows/deploy-mobile-dashboard.yml`. In repository **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. After the deployment workflow succeeds, the dashboard is available at `https://sakurachris0-max.github.io/open-browser-agent/`.

## GitHub Actions cloud browser

The repository also includes a manually triggered cloud browser workflow. It launches an isolated Chromium session on a GitHub-hosted runner and accepts either a basic public-URL inspection or a validated, read-only task plan prepared by ChatGPT. The mobile dashboard can dispatch the same fixed workflow directly through the optional Cloudflare Worker; otherwise, the user can start it manually in GitHub Actions. It uploads a JSON report plus a screenshot. It works while the Windows PC is off and does not use local Ollama or an OpenAI API key.

See [docs/cloud-browser-agent.md](docs/cloud-browser-agent.md) for the supported JSON task format and limitations. The cloud runner only supports read-only navigation, waiting, text/link extraction and screenshots; sessions are ephemeral and no login or sensitive actions should be used. For secure one-tap mobile dispatch, see [docs/mobile-direct-dispatch.md](docs/mobile-direct-dispatch.md). It requires a separately deployed Cloudflare Worker and a narrowly permissioned GitHub App; no GitHub token is embedded in the public page. The dashboard checks the Worker health endpoint before enabling GitHub sign-in and direct dispatch. If the backend is unavailable, the manual workflow remains the fallback. The Android setup hub is available at [mobile/cloudflare.html](mobile/cloudflare.html), with a separate guide to the Cloudflare Worker and Cloudflare MCP setup in [docs/cloudflare-android-setup.md](docs/cloudflare-android-setup.md). Cloudflare MCP and the mobile Worker dispatch are separate integrations.

## ChatGPT-first codebase understanding

ChatGPT is the primary assistant for repository review and GitHub operations in this connected workspace. Repository write capability depends on the connected integration: this workspace has a write-enabled GitHub integration; the standard GitHub connector may be read-only. Claude Code is not required. Understand Anything is an optional upstream knowledge-graph tool; it is not itself a ChatGPT plugin. The architecture, boundaries, and optional Windows/Codex installation path are documented in [docs/understand-anything-chatgpt-integration.md](docs/understand-anything-chatgpt-integration.md).

Use the connected GitHub integration from ChatGPT for repository work; verify its read/write permissions before relying on it to commit changes. For local, offline analysis, the separate Goose + Ollama setup remains available. Do not confuse a ChatGPT subscription with an OpenAI API key: unattended scripts and GitHub Actions model calls need a separately configured API-compatible provider or a local model.

The Claude-specific client guide remains available as an optional legacy setup, but it is not the recommended operating path.

## Development

Run `npm run check` for TypeScript compilation and unit tests. GitHub Actions runs the same checks on pushes and pull requests.

## REA (optional)

REA is a separate reverse-engineering tool and is not required by this browser agent. See [docs/rea-setup.md](docs/rea-setup.md) for its official installation route. A skill or repository file does not activate REA inside ChatGPT.

## Roadmap

1. Multi-tab and named-session support.
2. Search and structured extraction adapters.
3. An append-only audit log for native user approvals, plus device-level testing of Android notification delivery and expiry behavior.
4. Cancellation and richer per-step progress events.
5. Expanded browser and MCP integration tests.

## License

MIT
