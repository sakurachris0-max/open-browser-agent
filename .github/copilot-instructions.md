# Cloudflare agent instructions

## Project context
- This repository contains the Open Browser Agent and the Cloudflare Worker `open-browser-agent-dispatch` in `cloud/dispatch-worker/`.
- The dispatch Worker is a secure broker for a fixed, read-only GitHub Actions workflow. It is not the browser execution environment.
- Read `AGENTS.md`, `docs/cloudflare-android-setup.md`, and `docs/mobile-direct-dispatch.md` before changing Cloudflare or authentication code.

## Cloudflare tools
- This project already uses Wrangler: `cloud/dispatch-worker/wrangler.toml` exists. Use Wrangler for this Worker; do not introduce the `cf` CLI or a second deployment system into this project.
- Cloudflare Skills are the domain guidance layer. Install them in a Copilot-capable development environment with:
  `npx skills add https://github.com/cloudflare/skills`
- The project-level Cloudflare MCP server is configured in `.github/mcp.json`. On first use, complete the Cloudflare OAuth flow in the Copilot host if it requests authentication.
- Use Cloudflare MCP for account-level inspection and supported resource operations. Use Wrangler for local Worker development and deployment.
- Do not claim that Cloudflare MCP is authenticated merely because this configuration file exists.

## Security and deployment
- Never commit API tokens, OAuth client secrets, Worker secrets, session secrets, cookies, or account credentials.
- Never ask the user to paste secrets into chat or source files.
- The existing GitHub Actions deployment expects repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and, when enabling GitHub App OAuth, `APP_CLIENT_ID`, `APP_CLIENT_SECRET`, `SESSION_SECRET`.
- GitHub repository secrets must be added by an authorized user in Settings → Secrets and variables → Actions. Do not assume an agent can write the Secrets API.
- Preserve the least-privilege GitHub App permissions documented in `docs/mobile-direct-dispatch.md`.
- Never broaden the dispatch Worker into an arbitrary GitHub API proxy or arbitrary workflow dispatcher.
- Validate Worker changes with the existing tests and deployment workflow. Report actual run results; do not infer a successful deployment from a commit.

## Working approach
- Inspect the current Worker source, Wrangler configuration, tests, and workflows before making changes.
- Keep changes minimal and preserve the current authentication boundaries.
- Separate Cloudflare MCP OAuth, Cloudflare API-token deployment, and GitHub App OAuth; they are three different authentication paths.
