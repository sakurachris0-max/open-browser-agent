# TinyFish Agent API integration

This repository includes an optional, manually triggered integration with the TinyFish Agent API. It is separate from the existing local Playwright MCP server and the existing GitHub Actions Chromium workflow. It does not replace either one and does not make this project a TinyFish clone.

## One-time setup

Create or rotate an API key in the TinyFish dashboard, then add it to this repository:

1. Open **Settings → Secrets and variables → Actions**.
2. Select **New repository secret**.
3. Set the name to `TINYFISH_API_KEY`.
4. Paste the newly generated key as the value and save.

Never commit the key, put it in workflow inputs, or print it in logs. The workflow passes it to the runner as an environment variable and sends it to TinyFish only in the `X-API-Key` request header.

## Run a task

1. Open the repository **Actions** tab.
2. Select **TinyFish Agent**.
3. Select **Run workflow**.
4. Enter a public HTTP(S) target URL and a read-only research goal.
5. Start the workflow.
6. Open the run summary or download the `tinyfish-agent-results-<run-id>` artifact.

The workflow uses TinyFish's streaming Agent endpoint:

`POST https://agent.tinyfish.ai/v1/automation/run-sse`

The request body contains `url` and `goal`. The runner captures the Server-Sent Events stream, parses JSON event payloads when possible, and saves both a structured JSON result and the original stream. No TinyFish SDK dependency is required; the script uses Node.js built-in `fetch`.

## Safety and cost

- This workflow is manual-only (`workflow_dispatch`); it does not run on pushes, schedules, or automatically from the public mobile dashboard.
- The task is framed as read-only research. The prompt tells the provider agent not to log in, submit forms, send messages, purchase, alter accounts, upload, or delete. This is a behavioral instruction, **not a technical enforcement boundary**. Do not use this workflow for authenticated websites, private data, payments, account changes, or any consequential action.
- URL validation only enforces HTTP(S), no embedded credentials, and a bounded URL length. It is not a complete network/SSRF defense. Use public sites you trust.
- TinyFish Agent usage is metered according to the provider's current terms and account limits. Search and Fetch are separate products/endpoints; this workflow invokes Agent only.
- Requests time out after four minutes. Response capture is limited to 4 MB. Workflow artifacts are retained for seven days.
- A missing secret causes a clear setup error. No placeholder key is stored in the repository.

## Troubleshooting

- **Missing secret:** confirm the exact secret name is `TINYFISH_API_KEY` and that it is a repository Actions secret.
- **401/403:** rotate the key in TinyFish and replace the GitHub secret.
- **429:** check TinyFish rate limits, wallet balance, or account usage.
- **Timeout:** retry with a narrower goal and a simpler public page.
- **No output artifact:** inspect the workflow log for the API error; never paste the API key into an issue or log.

## Official references

- TinyFish cookbook: https://github.com/tinyfish-io/tinyfish-cookbook
- TinyFish API dashboard: https://agent.tinyfish.ai/api-keys
- GitHub Actions secrets: https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets
