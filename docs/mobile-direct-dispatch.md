# Secure mobile workflow dispatch

The static GitHub Pages dashboard must never contain a GitHub token or app secret. Direct workflow dispatch therefore uses a small Cloudflare Worker as a trusted OAuth/API broker. The Worker is restricted to the repository owner, one repository, one workflow, one branch, and the existing read-only task schema.

## Architecture

1. The mobile page redirects to the Worker login endpoint.
2. The Worker starts GitHub App user authorization and validates the OAuth state cookie on callback.
3. The Worker exchanges the authorization code server-side, verifies that the GitHub login is exactly **sakurachris0-max**, and creates a 10-minute AES-GCM-encrypted session.
4. The encrypted session is returned only in the URL fragment. The page removes the fragment immediately and keeps the session in memory (not localStorage/sessionStorage).
5. The page sends the task JSON to the Worker with a Bearer session. The Worker verifies the session and GitHub identity, validates the read-only task schema, and dispatches only **.github/workflows/cloud-browser-agent.yml** on **main**.
6. Optionally, the page can POST the encrypted session to the Android Bridge at `http://127.0.0.1:8765/cloud-session`. This is a separate, authenticated loopback-only handoff; the Bridge keeps the encrypted value in RAM for at most 10 minutes. The local MCP process retrieves it through `GET /cloud-session` using the Bridge bearer token configured as `OBA_ANDROID_BRIDGE_TOKEN`.
7. GitHub Actions remains the execution environment. Results are read from the public workflow history/artifacts.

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

## 2. Configure the existing GitHub App

Use the existing GitHub App **Open Browser Agent** owned by **sakurachris0-max**; do not create a duplicate App.

1. Open **GitHub → Settings → Developer settings → GitHub Apps → Open Browser Agent → Edit**.
2. In the user authorization settings, enable the user authorization (OAuth) flow if it is not already enabled.
3. Set the **User authorization callback URL** to **https://open-browser-agent-dispatch.sakurachris0-max.workers.dev/auth/callback**.
4. Keep the App installed only on this account and selected repository **open-browser-agent**.
5. Under **Repository permissions**, set **Actions: Read and write** and leave **Metadata: Read-only**. Do not grant Contents, Administration, Secrets, or other permissions.
6. Save the App. Its Client ID is a public identifier and is pinned in the deployment workflow; do not substitute the numeric App ID or Client Secret.

The workflow-dispatch API requires Actions repository permission **write** for GitHub App user access tokens. See [GitHub's workflow dispatch API documentation](https://docs.github.com/en/rest/actions/workflows?apiVersion=2026-03-10).

## 3. Add only the private GitHub App and session secrets

In **Settings → Secrets and variables → Actions**, add or verify these two repository secrets:

- **APP_CLIENT_SECRET** — the Client Secret from the existing GitHub App.
- **SESSION_SECRET** — a unique random value with at least 32 characters.

Do not create an **APP_CLIENT_ID** secret. Client IDs are public; the deployment workflow uses the confirmed Client ID from the existing App. Never share the Client Secret or Session Secret in chat, screenshots, the repository, or the mobile page.

The deployment workflow maps these two secrets plus the public Client ID to the Cloudflare Worker bindings **GITHUB_APP_CLIENT_ID**, **GITHUB_APP_CLIENT_SECRET**, and **SESSION_SECRET**. The Worker secret values are not printed in workflow logs.

Then run **Deploy Mobile Dispatch Worker** only when a code/config deployment is needed. The workflow checks the OAuth redirect against the pinned Client ID and exact Worker callback.

After deployment, check **<WORKER_URL>/api/health**. A configured Worker should return HTTP **200** with `{"ok":true,"ready":true,"service":"open-browser-agent-dispatch"}`. If the Worker is unavailable or any required GitHub App/session binding is missing, it should not be treated as ready; the dashboard must keep direct dispatch disabled and preserve the manual GitHub Actions fallback.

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
- The OAuth state is signed and bound to a short-lived HttpOnly, Secure, SameSite=Lax cookie. The authorization and token exchange both use the exact registered Worker callback URL.
- Dispatch requests require the exact configured Origin and an Authorization header; the Worker only accepts the fixed repository/workflow/ref.
- The Worker has no arbitrary proxy endpoint and does not expose OAuth tokens to the browser as plaintext.
- GitHub App user tokens can be revoked by uninstalling the App or revoking the authorization.
- A successful dispatch response means GitHub accepted the request, not that the browser task has completed.
- The current design does not persist a server-side session or task history. It uses short-lived encrypted bearer sessions; deploy only to an account you control.


## 5. Optional local MCP session handoff on Android

1. Build and install the Android Bridge APK from the **Android Bridge Build** workflow.
2. Open the Bridge app, start its API server, and copy the displayed Bridge Bearer token. Keep the server running.
3. In the mobile dashboard, sign in with GitHub. Enter the Bridge token in the optional local MCP handoff field and tap **An lokale Bridge übertragen**.
4. In the Termux shell used to launch the MCP server, enter the Bridge token at a hidden prompt and enable cloud dispatch:\n\n   ```sh\n   read -s OBA_ANDROID_BRIDGE_TOKEN\n   export OBA_ANDROID_BRIDGE_TOKEN\n   export OBA_CLOUD_DISPATCH_ENABLED=true\n   ```\n\n   Keep this shell session open when starting the MCP process. Do not paste the GitHub OAuth session into Termux or ChatGPT.
5. The MCP client retrieves the encrypted session from `127.0.0.1:8765` on demand. The Bridge never writes it to disk and clears it when the service stops, the Bridge token rotates, or 10 minutes elapse.

The browser may ask permission to access a local device/network endpoint. Allow this only for the trusted GitHub Pages dashboard. The Bridge endpoint accepts browser writes only from the exact dashboard origin and does not allow browser-origin reads of the stored session. If the local handoff is unavailable, direct dashboard dispatch and manual GitHub Actions dispatch remain independent.
