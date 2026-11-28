# Cloudflare agent instructions

## Project context
- This repository contains the Open Browser Agent and the Cloudflare Worker `open-browser-agent-dispatch` in `cloud/dispatch-worker/`.
- The dispatch Worker is a secure broker for a fixed, read-only GitHub Actions workflow. It is not the browser execution environment.
- Read `AGENTS.md`, `docs/cloudflare-android-setup.md`, and `docs/mobile-direct-dispatch.md` before changing Cloudflare or authentication code.

## Cloudflare tools
- This project already uses Wrangler: `cloud/dispatch-worker/wrangler.toml` exists. Use Wrangler for this Worker; do not introduce the `cf` CLI or a second deployment system.
- Cloudflare Skills are optional domain guidance. Install them only in a Copilot-capable development environment with: `npx -y skills add cloudflare/skills --skill '*' --yes --global`.
- Repository-level Copilot Cloud Agent MCP settings are configured in GitHub Settings → Copilot → MCP servers. This is separate from `.github/mcp.json`, which is a client/project configuration file and is not the source of truth for the GitHub.com repository setting.
- The official Cloudflare API MCP endpoint is `https://mcp.cloudflare.com/mcp`. It supports OAuth and direct Cloudflare API-token Bearer authentication. GitHub Copilot Cloud Agent repository MCP settings do not support remote OAuth MCP servers, so use a dedicated, least-privilege Cloudflare API token stored as a Copilot Agents secret named with the `COPILOT_MCP_` prefix.
- For read-only investigation, use an account-scoped token with only the minimum read permissions needed (including Account Resources: Read for account-token account discovery, and Workers Scripts: Read for Worker inspection). Do not reuse the existing Worker deployment token, which has Workers Scripts: Edit.
- In the MCP settings, explicitly allowlist only required tools (normally `docs`, `search`, and `execute`). The token's Cloudflare permissions must enforce the actual access boundary; `execute` can invoke Cloudflare API operations allowed by that token.
- Do not claim that MCP is authenticated merely because configuration or an Agents secret exists. Verify with an actual Copilot Cloud Agent session and a harmless read-only Worker lookup.
- Cloudflare MCP's `whoami` is useful for identifying the credential context, but do not expose account identifiers or personal email addresses in logs or chat unnecessarily.

## Security and deployment
- Never commit API tokens, OAuth client secrets, Worker secrets, session secrets, cookies, or account credentials.
- Never ask the user to paste secrets into chat or source files.
- The existing GitHub Actions deployment expects repository Actions secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and, when enabling GitHub App OAuth, `APP_CLIENT_ID`, `APP_CLIENT_SECRET`, and `SESSION_SECRET`. These are distinct from Copilot Agents secrets.
- GitHub repository secrets must be added by an authorized user in Settings → Secrets and variables → Agents or Actions, as appropriate. Do not assume an agent can write the Secrets API.
- Preserve the least-privilege GitHub App permissions documented in `docs/mobile-direct-dispatch.md`.
- Never broaden the dispatch Worker into an arbitrary GitHub API proxy or arbitrary workflow dispatcher.
- Validate Worker changes with the existing tests and deployment workflow. Report actual run results; do not infer a successful deployment from a commit.

## Working approach
- Inspect the current Worker source, Wrangler configuration, tests, and workflows before making changes.
- Keep changes minimal and preserve the current authentication boundaries.
- Separate Copilot Cloud Agent MCP API-token authentication, Cloudflare API-token deployment, and GitHub App OAuth; they are three different authentication paths.
