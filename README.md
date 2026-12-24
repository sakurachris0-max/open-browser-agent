# Open Browser Agent

An independent, self-hostable browser automation service built on Playwright and the Model Context Protocol (MCP). It provides a local persistent Chromium session and composable tools to navigate, inspect and interact with web pages.

This is an original implementation. It is not affiliated with TinyFish and does not copy TinyFish's proprietary hosted service.

## Current status

**Early MVP — local browser control.** The first version exposes browser lifecycle, navigation, page snapshots, CSS-selector interaction, waits, link extraction and screenshots. It does not yet provide a hosted browser fleet, search API, CAPTCHA solving, stealth/evasion or a self-directed LLM planner. The connected assistant supplies the reasoning loop by calling MCP tools.

## Autonomous orchestration architecture

The assistant is the planner and orchestrator; this repository supplies browser execution. The additive v1 architecture, risk policy, approval boundaries, provider exclusions and implementation phases are documented in [docs/autonomous-orchestration-architecture.md](docs/autonomous-orchestration-architecture.md). The cloud browser remains strictly read-only; consequential actions require explicit, action-specific approval through the host assistant.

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
| `browser_click` | Click the first CSS selector match |
| `browser_fill` | Fill a form control |
| `browser_wait` | Wait for a selector to become visible |
| `browser_links` | Extract up to 200 HTTP(S) links with bounded text and URL lengths; credential-bearing and unsafe schemes are discarded |
| `browser_screenshot` | Return a viewport screenshot |
| `browser_run_steps` | Execute up to 25 ordered actions with a per-step result trace |
| `browser_status` | Inspect session status |
| `browser_close` | Close browser while retaining its profile |
| `browser_plan_task` | Create a bounded plan using a configured local OpenAI-compatible LLM |
| `browser_request_action_approval` | Create an exact, five-minute approval request for a consequential action |
| `browser_grant_action_approval` | Grant one pending request after explicit user approval |
| `browser_deny_action_approval` | Deny or cancel a pending approval |
| `browser_execute_approved_action` | Execute one approved login, purchase, or message action |
| `browser_dispatch_approved_deployment` | Dispatch one approved GitHub Actions workflow |

## Configuration

- `OBA_PROFILE_DIR`: persistent browser profile directory. Defaults to `~/.open-browser-agent/profile`.
- `OBA_HEADLESS`: set to `false` to show the browser window where a display is available. Defaults to headless.
- `OBA_READ_ONLY`: set to `true` to block browser requests other than GET/HEAD. Defaults to `false` for backward compatibility. This is a network guard, not a complete approval system: GET requests and page-local clicks can still have side effects.
- `OBA_ALLOW_INTERACTIONS`: set to `true` to enable `browser_click`, `browser_fill`, and click/fill steps in `browser_run_steps`. Defaults to `false`; read-only inspection remains available without this setting. This is an explicit opt-in, not a per-action human approval system.
- `OBA_LLM_BASE_URL`: base URL of a local OpenAI-compatible chat-completions server. Defaults to `http://127.0.0.1:11434/v1`.
- `OBA_LLM_MODEL`: model name exposed by the local compatible server. Required for `browser_plan_task`.
- `OBA_LLM_API_KEY`: optional bearer token for the local compatible server.
- `OBA_APPROVAL_HOST_SECRET`: required host signing secret for consequential action approvals. Keep it out of source control.
- `GITHUB_TOKEN`: required only for an approved GitHub Actions deployment dispatch.
- `GITHUB_API_URL`: optional GitHub API base URL. Defaults to `https://api.github.com`.

Only HTTP and HTTPS navigation is accepted. URLs with embedded credentials are rejected. Browser profiles contain login cookies and other sensitive session data; keep the profile directory private and never commit it. The local MCP browser is not a network sandbox: it can reach localhost, private LAN services and any sites available to the machine, and its interaction tools can click and fill forms only when `OBA_ALLOW_INTERACTIONS=true` is explicitly configured. GET requests and page scripts can still have side effects even when `OBA_READ_ONLY=true`. Connect it only to a trusted assistant/client and use trusted tasks. Do not expose the stdio server through an unauthenticated network bridge.

## Mobile control dashboard

A static, mobile-first dashboard is available at `mobile/index.html`. It prepares validated read-only task JSON, shows recent workflow runs, and supports both a manual GitHub Actions handoff and optional one-tap dispatch. The direct dispatch button is enabled only after the configured Cloudflare Worker returns a valid health response and a short-lived GitHub App session is established. If the Worker is unavailable or not configured, the dashboard keeps the manual GitHub workflow available and disables direct dispatch. The page stores no GitHub token or long-lived session.

Deployment uses `.github/workflows/deploy-mobile-dashboard.yml`. In repository **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. After the deployment workflow succeeds, the dashboard is available at `https://sakurachris0-max.github.io/open-browser-agent/`.

## GitHub Actions cloud browser

The repository also includes a manually triggered cloud browser workflow. It launches an isolated Chromium session on a GitHub-hosted runner and accepts either a basic public-URL inspection or a validated, read-only task plan prepared by ChatGPT. The mobile dashboard can dispatch the same fixed workflow directly through the optional Cloudflare Worker; otherwise, the user can start it manually in GitHub Actions. It uploads a JSON report plus a screenshot. It works while the Windows PC is off and does not use local Ollama or an OpenAI API key.

See [docs/cloud-browser-agent.md](docs/cloud-browser-agent.md) for the supported JSON task format and limitations. The cloud runner only supports read-only navigation, waiting, text/link extraction and screenshots; sessions are ephemeral and no login or sensitive actions should be used. For secure one-tap mobile dispatch, see [docs/mobile-direct-dispatch.md](docs/mobile-direct-dispatch.md). It requires a separately deployed Cloudflare Worker and a narrowly permissioned GitHub App; no GitHub token is embedded in the public page. The dashboard checks the Worker health endpoint before enabling GitHub sign-in and direct dispatch. If the backend is unavailable, the manual workflow remains the fallback. The Android setup hub is available at [mobile/cloudflare.html](mobile/cloudflare.html), with a separate guide to the Cloudflare Worker and Cloudflare MCP setup in [docs/cloudflare-android-setup.md](docs/cloudflare-android-setup.md). Cloudflare MCP and the mobile Worker dispatch are separate integrations.

## ChatGPT-first codebase understanding

ChatGPT is the primary assistant for repository review and GitHub operations in this connected workspace. Repository write capability depends on the connected integration: this workspace has a write-enabled GitHub integration; the standard GitHub connector may be read-only. Claude Code is not required. Understand Anything is an optional upstream knowledge-graph tool; it is not itself a ChatGPT plugin. The architecture, boundaries, and optional Windows/Codex installation path are documented in [docs/understand-anything-chatgpt-integration.md](docs/understand-anything-chatgpt-integration.md).

Use the connected GitHub integration from ChatGPT for repository work; verify its read/write permissions before relying on it to commit changes. For local, offline analysis, the separate Goose + Ollama setup remains available. Do not confuse a ChatGPT subscription with an OpenAI API key: unattended scripts and GitHub Actions model calls need a separately configured API-compatible provider or a local model.

The Claude-specific client guide remains available as an optional legacy setup, but it is not the recommended operating path.

## Optional TinyFish Agent API

An optional, manually triggered TinyFish integration is available for read-only web research. It runs on GitHub Actions and stores the API key only as the repository Actions secret `TINYFISH_API_KEY`. It does not replace the local Playwright MCP server or the existing Cloud Browser Agent workflow.

Setup, run instructions, limitations and troubleshooting: [docs/tinyfish-integration.md](docs/tinyfish-integration.md). Workflow: **Actions → TinyFish Agent**. Agent usage is metered by TinyFish; use only public sites and read-only research tasks.

## Development

Run `npm run check` for TypeScript compilation and unit tests. GitHub Actions runs the same checks on pushes and pull requests.

## REA (optional)

REA is a separate reverse-engineering tool and is not required by this browser agent. See [docs/rea-setup.md](docs/rea-setup.md) for its official installation route. A skill or repository file does not activate REA inside ChatGPT.

## Roadmap

1. Multi-tab and named-session support.
2. Search and structured extraction adapters.
3. Durable approval replay storage and append-only audit logging.
4. Independent approval-protocol security review.
5. Domain-specific verified login, checkout, messaging, and deployment adapters.

## License

MIT
