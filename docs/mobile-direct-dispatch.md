# Secure mobile workflow dispatch

The static GitHub Pages dashboard must never contain a GitHub token or app secret. Direct workflow dispatch therefore uses a small Cloudflare Worker as a trusted OAuth/API broker. The Worker is restricted to the repository owner, one repository, one workflow, one branch, and the existing read-only task schema.

## Architecture

1. The mobile page redirects to the Worker login endpoint.
2. The Worker starts GitHub App user authorization and validates the OAuth state cookie on callback.
3. The Worker exchanges the authorization code server-side, verifies that the GitHub login is exactly **sakurachris0-max**, and creates a 10-minute AES-GCM-encrypted session.
4. The encrypted session is returned only in the URL fragment. The page removes the fragment immediately and keeps the session in memory (not localStorage/sessionStorage).
5. The page sends the task JSON to the Worker with a Bearer session. The Worker verifies the session and GitHub identity, validates the read-only task schema, and dispatches only **.github/workflows/cloud-browser-agent.yml** on **main**.
6. GitHub Actions remains the execution environment. Results are read from the public workflow history/artifacts.

The Worker accepts requests only from the exact GitHub Pages origin. It has no endpoint for arbitrary GitHub API calls, repository writes, arbitrary workflow names, or arbitrary refs. The browser runner retains its own URL and network safety checks.

## 1. Deploy the Worker once to obtain its URL

A Cloudflare account is required. The Worker is designed for the free Workers plan; check current plan limits before deploying.

1. Install Node.js 20+ on a trusted computer.
2. From the repository root, run:

   ```bash
   cd cloud/dispatch-worker
   npm install
   npx wrangler login
   npx wrangler deploy
   ```

3. Copy the deployed Worker base URL (the **https://…workers.dev** address). At this stage, the login endpoint will return a configuration error because the GitHub App secrets are not set yet; that is expected.

## 2. Create and install a GitHub App

While signed in as **sakurachris0-max**:

1. Open **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Name: **Open Browser Agent Mobile Dispatch**.
3. Homepage URL: **https://sakurachris0-max.github.io/open-browser-agent/**.
4. User authorization callback URL: **<WORKER_URL>/auth/callback** (replace WORKER_URL with the exact deployed Worker base URL).
5. Disable webhook delivery (no webhook is used).
6. Under **Repository permissions**, set **Actions: Read and write** and leave **Metadata: Read-only**. Do not grant Contents, Administration, Secrets, or other permissions.
7. Under **Where can this GitHub App be installed?**, select **Only on this account**.
8. Enable the user authorization (OAuth) flow for the App. Save the App.
9. Install the App and select **Only select repositories → open-browser-agent**.
10. Record the App's Client ID and generate a Client Secret. Do not paste either value into ChatGPT, the repository, or the mobile page.

The workflow-dispatch API requires Actions repository permission **write** for GitHub App user access tokens. See [GitHub's workflow dispatch API documentation](https://docs.github.com/en/rest/actions/workflows?apiVersion=2026-03-10).

## 3. Add Worker secrets

From the Worker directory, add secrets without committing them:

   ```bash
   npx wrangler secret put GITHUB_APP_CLIENT_ID
   npx wrangler secret put GITHUB_APP_CLIENT_SECRET
   npx wrangler secret put SESSION_SECRET
   ```

For SESSION_SECRET, generate at least 32 random characters, for example with **openssl rand -base64 32**. Use a unique value and keep it private. Redeploy after changing non-secret configuration if required.

Check **<WORKER_URL>/api/health**; it should return **{"ok":true,"service":"open-browser-agent-dispatch"}**.
## 3. Connect the dashboard

In **mobile/index.html**, set **DISPATCH_API_BASE** to the exact deployed Worker base URL (no trailing slash), commit the change, and wait for the GitHub Pages deployment. The frontend code is intentionally inert until this endpoint is configured.

## 4. Verify safely

1. Open the dashboard over HTTPS and tap **Mit GitHub verbinden**.
2. Authorize the GitHub App as **sakurachris0-max**.
3. Generate a read-only task for **https://example.com**.
4. Tap **Cloud-Auftrag starten** and confirm the success message.
5. Open the Actions run history. A new **Cloud Browser Agent** run should appear.
6. Confirm the run succeeds and inspect the report and screenshot artifact.

## Security notes

- Never put a Personal Access Token, OAuth Client Secret, App private key, or Worker secret in GitHub Pages HTML/JavaScript.
- The encrypted session expires after 10 minutes and is held in JavaScript memory only. Reloading the page requires signing in again.
- The Worker verifies the GitHub account on every dispatch and rejects other accounts.
- The OAuth state is held in a short-lived HttpOnly, Secure, SameSite=Lax cookie.
- Dispatch requests require the exact configured Origin and an Authorization header; the Worker only accepts the fixed repository/workflow/ref.
- The Worker has no arbitrary proxy endpoint and does not expose OAuth tokens to the browser as plaintext.
- GitHub App user tokens can be revoked by uninstalling the App or revoking the authorization.
- A successful dispatch response means GitHub accepted the request, not that the browser task has completed.
- The current design does not persist a server-side session or task history. It uses short-lived encrypted bearer sessions; deploy only to an account you control.
