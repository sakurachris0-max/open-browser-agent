# GitHub Actions Cloud Browser

This workflow runs Chromium on a GitHub-hosted Ubuntu runner. It does not require the Windows PC, Ollama, Goose, or a local browser.

## Run a basic inspection

1. Open the repository's **Actions** tab.
2. Select **Cloud Browser Agent**.
3. Tap **Run workflow**.
4. Keep the default task JSON empty and enter a public URL in `target_url`.
5. Start the workflow and open the resulting run.
6. Read the automatically generated **Run summary** on the workflow page, or download `cloud-browser-results-<run-id>`.

## Run a ChatGPT-prepared task

ChatGPT can prepare a small JSON plan. Paste it into the optional `task_json` field (maximum 9,000 characters). On mobile, a single-line JSON value is recommended to reduce accidental duplicate paste content. Example:

```json
{
  "startUrl": "https://example.com",
  "steps": [
    { "action": "extract_text", "selector": "body", "maxChars": 3000 },
    { "action": "extract_links", "limit": 10 },
    { "action": "screenshot" }
  ]
}
```

Supported actions are deliberately read-only:

- `navigate`: open another public HTTP(S) page.
- `wait`: wait for a CSS selector to become visible.
- `extract_text`: read text from a CSS selector.
- `extract_links`: collect public HTTP(S) links.
- `extract_metadata`: read page title, meta description, Open Graph title/description, canonical URL, and up to 20 headings.
- `screenshot`: capture the current page.

A task must contain `startUrl` and between 1 and 12 steps. Each step is validated against a strict schema. Unknown fields and actions are rejected. The JSON parser and schema are isolated in `scripts/task-schema.mjs` and covered by tests for malformed JSON, unknown actions/fields, empty or oversized plans, and payloads over 9,000 characters. Metadata extraction is sanitized after leaving the page context: the page title is limited to 500 characters, each meta field to 1,000 characters, each heading to 300 characters, and at most 20 valid H1–H3 headings are retained. Unexpected field types become `null` (or an empty title/headings list). Canonical URLs and extracted links are sanitized separately: only HTTP(S), no embedded credentials, and a maximum raw and normalized URL length of 2,000 characters; oversized link URLs are discarded inside the browser context before transfer, invalid links are discarded, and link text is capped at 300 characters. The extracted link list is limited to the requested count and never exceeds 50 entries. These policies are covered by dedicated tests. Clicks, form filling, logins, purchases, sending messages, account changes, downloads and destructive actions are intentionally not supported.

## Automatic run summary and results

Each run now writes `report.json`, `summary.md`, and `browser.png`. The human-readable summary is also appended to the GitHub Actions **job summary**, so it can be reviewed directly on the run page without downloading the artifact. It includes status, requested/final URL, page title, HTTP status, per-step outcomes, a bounded text excerpt, and up to ten extracted links. Page-derived text is escaped before Markdown rendering.

## Results

The artifact contains:

- `report.json`: task status, final URL, page title, HTTP status, per-step results and timestamp.
- `browser.png`: full-page screenshot.

## Safety and limitations

- Only HTTP and HTTPS URLs are accepted; embedded credentials, local/private targets, and known special-use IPv4 ranges are blocked. IPv6 targets are accepted only from the global-unicast 2000::/3 range, with transition, documentation, mapped and NAT64 ranges blocked conservatively. DNS hostnames are checked against all returned address records before navigation and for browser requests.
- URL safety rules are isolated in `scripts/url-safety.mjs` and covered by automated tests for private/reserved IPv4, non-global and transition IPv6, unsafe schemes, credentials, local hosts, and public IP literals. The request-method policy is isolated in `scripts/request-policy.mjs` and tested to reject POST, PUT, PATCH, DELETE and OPTIONS before URL validation.
- Only GET and HEAD browser requests are allowed. The workflow is intended for public, unauthenticated pages. The request guard is installed at browser-context level so it also covers popup pages; service workers are disabled and downloads are not accepted.
- Before Chromium starts, the runner installs and verifies IPv4/IPv6 destination-deny rules, blocks UDP egress (including QUIC and WebRTC/STUN), and allows DNS only to exact resolver addresses discovered from `/etc/resolv.conf`, the systemd-resolved upstream file, and `resolvectl dns` where available. This covers hosts where the resolv.conf entry is only a local DNS stub. Chromium QUIC is disabled as defense in depth. The browser URL guard allows only standard HTTP/HTTPS ports 80/443. This is still not a complete default-deny sandbox because runner-level TCP egress outside the browser request guard is not restricted to those ports.
- Website scripts still execute in Chromium. Do not use this workflow for sensitive sites or pages that expose private information.
- DNS answers are checked before navigation and for each intercepted browser request, but the browser connection is not pinned to the checked IP address. DNS rebinding (a time-of-check/time-of-use race) is therefore not fully eliminated. Do not expose this workflow as a public service or use it with untrusted target URLs; a future hardened deployment needs an egress-enforcing proxy or network-level destination allowlist.
- ChatGPT does not start the workflow automatically in this free, manual handoff design. It prepares the JSON; you paste it into GitHub Actions and start the run.
- No OpenAI API key, Claude subscription, local Ollama instance or always-on PC is needed.
- Each run is isolated and ephemeral. Browser cookies and sessions are not retained.
- GitHub Actions usage is subject to GitHub's current runner quotas and usage limits. Artifacts are retained for seven days.
