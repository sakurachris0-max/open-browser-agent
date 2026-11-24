# Cloudflare setup for Android and Open Browser Agent

This guide keeps two separate Cloudflare integrations distinct. They solve different problems and use different authentication.

## A. Use Open Browser Agent from an Android phone

The Android entry point is the GitHub Pages mobile dashboard:

- Dashboard: https://sakurachris0-max.github.io/open-browser-agent/
- Worker deployment workflow: https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/deploy-mobile-dispatch-worker.yml
- Browser workflow history: https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/cloud-browser-agent.yml

The dashboard creates a validated, read-only browser task. Once the Cloudflare dispatch Worker and GitHub App are configured, the dashboard can dispatch the task without manually pasting JSON into GitHub Actions. The browser task itself runs on a GitHub-hosted runner; Cloudflare is the secure dispatch broker, not the browser execution environment.

### One-time Worker setup

Follow [Secure mobile workflow dispatch](mobile-direct-dispatch.md) for the full procedure.

1. Create a Cloudflare account and copy the Cloudflare Account ID.
2. Create a Cloudflare API token with the minimum permissions required to deploy this Worker. The token is used only by the GitHub Actions deployment workflow.
3. In GitHub repository Settings → Secrets and variables → Actions, add:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
4. Run **Deploy Mobile Dispatch Worker** in GitHub Actions. The first run deploys the Worker in bootstrap mode.
5. Create and install the restricted GitHub App as described in [mobile-direct-dispatch.md](mobile-direct-dispatch.md).
6. Add `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and a random `SESSION_SECRET` (at least 32 characters) as repository secrets.
7. Run the deployment workflow again. Configure the Worker URL in `mobile/index.html` as described in the dispatch guide and let GitHub Pages redeploy.
8. Open the dashboard on Android, connect GitHub, and run a read-only test against `https://example.com`.

Never paste Cloudflare or GitHub secrets into ChatGPT, the dashboard, source code, workflow inputs, or screenshots.

## B. Cloudflare MCP for an AI agent

Cloudflare's official agent setup instructions provide these steps for agents in the "other agents" category:

Install Cloudflare Skills:

```bash
npx -y skills add cloudflare/skills --skill '*' --yes --global
```

Register the official remote MCP endpoint with a client that supports Streamable HTTP and OAuth:

```text
https://mcp.cloudflare.com/mcp
```

Cloudflare documents client-specific registration for Codex, Pi, OpenCode, Windsurf/Devin Desktop, Cursor and GitHub Copilot. OAuth is initiated on first tool use (or with the client-specific login command).

**Goose note:** Cloudflare's published setup prompt does not currently list Goose or provide a Goose-specific configuration. Do not assume that a generic MCP YAML example is validated. Confirm the current Goose remote-MCP transport and OAuth support in Goose's own documentation before adding a client configuration. The Cloudflare MCP endpoint is not itself an Android web page and cannot be used directly from ordinary Chrome.

## C. What works from Android

- The GitHub Pages dashboard is the mobile control surface for creating and dispatching read-only browser tasks.
- GitHub Actions runs the browser task in the cloud; the Windows laptop and local Ollama do not need to be running.
- Cloudflare's dashboard can be opened in the Android browser for account and Worker administration.
- Cloudflare MCP requires an MCP-capable host application. The static GitHub Pages dashboard does not implement an MCP client.

## D. Authentication is intentionally separate

| Integration | Authentication | Purpose |
|---|---|---|
| Worker deployment | Cloudflare API token stored as GitHub Actions secret + Account ID | Deploy/update the dispatch Worker |
| Mobile dispatch | GitHub App OAuth; short-lived encrypted session | Authorize the phone to dispatch one fixed workflow |
| Cloudflare MCP | Cloudflare OAuth in the MCP client | Let an AI agent use Cloudflare tools |

A successful Worker deployment does not mean the MCP server is connected. An MCP OAuth login does not deploy the dispatch Worker.

## Official source

Cloudflare's setup instructions: https://developers.cloudflare.com/agent-setup/prompt.md

These instructions are kept separate from project-specific deployment steps. Recheck the official source when updating supported clients or commands.
