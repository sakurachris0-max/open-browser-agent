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
6. Add `APP_CLIENT_SECRET` and a random `SESSION_SECRET` (at least 32 characters) as repository Actions secrets. The public GitHub App Client ID is pinned in the deployment workflow; do not create an `APP_CLIENT_ID` secret.
7. Run the deployment workflow again. Configure the Worker URL in `mobile/index.html` as described in the dispatch guide and let GitHub Pages redeploy.
8. Open the dashboard on Android, connect GitHub, and run a read-only test against `https://example.com`.

Never paste Cloudflare or GitHub secrets into ChatGPT, the dashboard, source code, workflow inputs, or screenshots.

## B. Cloudflare MCP for GitHub Copilot Cloud Agent

The repository-level MCP configuration for Copilot Cloud Agent is managed directly in GitHub:

- Repository Settings → Copilot → MCP servers.
- This is separate from the project/client configuration file `.github/mcp.json`; that file is not the source of truth for GitHub.com's repository-level Cloud Agent MCP settings.
- GitHub currently does not support remote MCP servers that use OAuth in repository-level Copilot Cloud Agent configuration.
- Cloudflare's official API MCP server supports direct Cloudflare API-token authentication with an `Authorization: Bearer <token>` header. Endpoint: `https://mcp.cloudflare.com/mcp`.

### Least-privilege setup

1. Do not reuse the existing `Open Browser Agent Worker Deploy` token. It has `Workers Scripts: Edit` and is intended for deployment, not Copilot inspection.
2. Create a separate Cloudflare account token restricted to this account, with only:
   - `Account Resources: Read` (needed for account-token account discovery).
   - `Workers Scripts: Read` (for read-only Worker inspection).
3. In GitHub repository Settings → Secrets and variables → Agents, create a repository Agents secret named `COPILOT_MCP_CLOUDFLARE_API_TOKEN`. Do not use an Actions secret for this purpose; Copilot Cloud Agent has a separate Agents secret store.
4. In Settings → Copilot → MCP servers, configure the Cloudflare server with type `http`, URL `https://mcp.cloudflare.com/mcp`, and an Authorization header referencing `$COPILOT_MCP_CLOUDFLARE_API_TOKEN`.
5. Allowlist only the Cloudflare MCP tools needed for the task, normally `docs`, `search`, and `execute`. The token's read-only Cloudflare permissions are the actual security boundary because `execute` can call API endpoints.
6. Verify from a real Copilot Cloud Agent session using a harmless read-only query (for example, list Worker scripts). A green JSON save message proves syntax validation only; it does not prove authentication or connectivity.

Cloudflare Skills are optional domain guidance and are installed separately in a Copilot-capable development environment. They are not required for the remote MCP connection.

Never paste Cloudflare tokens into ChatGPT, screenshots, source files, workflow inputs, or the dashboard. Store them only in the dedicated GitHub Agents secret.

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


## E. Audit existing Cloudflare access without creating another token

The repository includes a manual, read-only diagnostic workflow:

- [Cloudflare Read-only Audit](https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/cloudflare-readonly-audit.yml)
- It uses only the existing `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` Actions secrets.
- It sends a GET request to the Cloudflare Worker scripts inventory endpoint. It does not deploy, edit, delete, or retrieve Worker source, bindings, or secret values.
- The sanitized inventory report is retained as a GitHub Actions artifact for three days.
- A successful run proves that the existing token can read the Worker inventory. A 403/permission failure means the existing token cannot perform this read operation; do not broaden the deployment token just to make Copilot work.

To run it, open the workflow link, choose **Run workflow**, and start it on `main`. The connected GitHub integration available to this assistant does not expose a workflow-dispatch action, so the first run must be started in GitHub's Actions UI. No token value needs to be copied or shared.
