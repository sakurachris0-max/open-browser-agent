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

## 1. Prepare Cloudflare and deploy the Worker from GitHub

For the mobile overview and the distinction between Worker dispatch and Cloudflare MCP, see the [Cloudflare Android setup hub](cloudflare-android-setup.md).



A Cloudflare account is required. The Worker is designed for the free Workers plan; check current plan limits before deploying. This repository includes a GitHub Actions deployment workflow, so a local laptop is not required for deployment.

1. In Cloudflare, create an API token using the **Edit Cloudflare Workers** template. Restrict it to the account that will host the Worker.
2. Copy the Cloudflare **Account ID** from the account dashboard.
3. In this GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:
   - **CLOUDFLARE_API_TOKEN** — the Cloudflare API token.
   - **CLOUDFLARE_ACCOUNT_ID** — the Cloudflare Account ID.
4. Open **Actions → Deploy Mobile Dispatch Worker → Run workflow**:
   [Open Worker deployment workflow](https://github.com/sakurachris0-max/open-browser-agent/actions/workflows/deploy-mobile-dispatch-worker.yml).
5. Start the run. The first deployment is in bootstrap mode and does not yet have GitHub App credentials. Open the successful run and read the **Deploy Worker** step output to copy the deployed **workers.dev** URL.

Do not add the Cloudflare API token to source files, workflow inputs, or the mobile dashboard.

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

## 3. Add GitHub App and session secrets

In **Settings → Secrets and variables → Actions**, add these three repository secrets:

- **APP_CLIENT_ID** — the Client ID from the GitHub App.
- **APP_CLIENT_SECRET** — the Client Secret from the GitHub App.
- **SESSION_SECRET** — a unique random value with at least 32 characters. Generate it with a password manager or a cryptographically secure random generator (for example, `openssl rand -base64 32`). Do not send it in chat or commit it.

**Important:** GitHub reserves the `GITHUB_` prefix for its own system variables. Do not name repository secrets `GITHUB_APP_CLIENT_ID` or `GITHUB_APP_CLIENT_SECRET`; GitHub rejects those names. The deployment workflow reads `APP_CLIENT_ID`, `APP_CLIENT_SECRET`, and `SESSION_SECRET`, then maps them to the Cloudflare Worker secret names `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and `SESSION_SECRET`.

Then run **Deploy Mobile Dispatch Worker** again. It will update the Worker and synchronize the three secrets to Cloudflare. The Worker secret values are not printed in the workflow log.

Check **<WORKER_URL>/api/health** after all three secrets have been deployed. It should return HTTP **200** and **{"ok":true,"ready":true,"service":"open-browser-agent-dispatch"}**. Before the GitHub App and session secrets exist, the endpoint returns HTTP **503** with `ready:false`; the mobile dashboard then keeps direct dispatch disabled and leaves the manual GitHub Actions route available.

## 3. Connect the dashboard

In **mobile/index.html**, set **DISPATCH_API_BASE** to the exact deployed Worker base URL (no trailing slash), commit the change, and wait for the GitHub Pages deployment. The frontend code is intentionally inert until this endpoint is configured. This is a one-line configuration change; do not put any token or secret into the file.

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
