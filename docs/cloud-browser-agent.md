# GitHub Actions Cloud Browser

This workflow runs Chromium on a GitHub-hosted Ubuntu runner. It does not require the Windows PC, Ollama, Goose, or a local browser.

## Start from the GitHub mobile app or website

1. Open the repository's **Actions** tab.
2. Select **Cloud Browser Agent**.
3. Tap **Run workflow**.
4. Enter a public website URL, for example `https://example.com`.
5. Start the workflow and open the resulting run.
6. When it finishes, download the artifact named `cloud-browser-results-<run-id>`.

The artifact contains:
- `report.json`: requested URL, final URL, HTTP status, page title, visible page text, and timestamp.
- `browser.png`: full-page screenshot.

## Current scope

This is the first cloud execution milestone: one isolated, headless Chromium session that opens a public URL, reads visible page content, captures a screenshot, and exits.

It is **not yet an autonomous AI planner** and does not currently accept arbitrary click/fill action sequences. The GitHub-hosted runner has no access to the user's local Ollama model or NVIDIA GPU. Each run is ephemeral; browser cookies and sessions are not retained between runs.

## Safety and limitations

- Only HTTP and HTTPS URLs are accepted.
- Embedded URL credentials and obvious local/private targets are blocked, including private IPs resolved by DNS.
- Use public pages only. Do not enter passwords, payment details, or other secrets.
- Do not use this initial workflow for purchases, payments, sending messages, account changes, or destructive actions.
- GitHub Actions usage is subject to GitHub's current runner quotas and usage limits.
- The browser session ends when the workflow completes. Artifacts are retained for seven days.
