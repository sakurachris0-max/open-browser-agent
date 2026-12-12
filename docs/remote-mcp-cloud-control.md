# Remote MCP Cloud Control — Architecture and Implementation Plan

## Status

Implementation branch: `feature/remote-mcp-cloud-control`

This document records the verified baseline and the staged design for connecting an MCP-capable ChatGPT client to the existing cloud browser without replacing local MCP or mobile dispatch.

## Verified baseline on `main`

- `src/server.ts` implements a local Playwright MCP server using `StdioServerTransport`.
- The local MCP server exposes browser lifecycle, navigation, snapshots, accessibility snapshots, click/fill (opt-in), waits, links, screenshots, and bounded step execution.
- `cloud/dispatch-worker/src/index.js` is a Cloudflare Worker for the mobile dashboard. It authenticates the GitHub owner through the existing GitHub App OAuth flow and dispatches only `.github/workflows/cloud-browser-agent.yml`.
- The mobile dispatch Worker is not an MCP server. Its current browser dispatch contract is limited to the validated read-only cloud task schema.
- `.github/workflows/cloud-browser-agent.yml` runs ephemeral Chromium on GitHub Actions and uploads `report.json`, `summary.md`, and `browser.png`.
- `scripts/task-schema.mjs`, `scripts/url-safety.mjs`, and `scripts/request-policy.mjs` enforce the cloud runner's read-only policy.
- The mobile OAuth session is encrypted and returned to the dashboard in a URL fragment. It is not a reusable MCP-client OAuth access token.

## Target architecture

ChatGPT MCP client → authenticated HTTPS Remote MCP endpoint → task broker → GitHub Actions cloud runner → result retrieval → MCP tool response.

The existing local stdio server and mobile dashboard remain supported as separate clients.

## Non-negotiable compatibility and safety constraints

1. Do not modify or remove the existing stdio MCP transport.
2. Do not change the existing mobile dashboard API contract (`/auth/login`, `/auth/callback`, `/api/health`, `/api/dispatch`).
3. Keep the existing read-only cloud workflow as the default execution mode.
4. Do not expose GitHub tokens, OAuth client secrets, session secrets, browser profiles, or cookies to the MCP client or workflow logs.
5. Do not treat an MCP tool call, a workflow dispatch acceptance, or a successful CI job as proof that the requested browser task completed. Return a task/run identifier and a distinct completion result.
6. Keep browser interactions disabled by default. Click/fill and any action that can submit, mutate, purchase, message, delete, or change account state must be separated behind an explicit approval mechanism. A boolean supplied by the model is not a sufficient human approval mechanism.
7. Validate public HTTP(S) destinations and enforce network egress controls at execution time. Do not rely solely on front-end validation.
8. Keep browser sessions ephemeral in the cloud. Do not transfer or persist the local Playwright profile into cloud execution.

## Implementation stages

### Stage 1 — Remote MCP protocol and authentication design

- Add a dedicated remote MCP service path; do not overload the mobile dispatch endpoints.
- Use the MCP Streamable HTTP transport and protocol version negotiation supported by the selected MCP SDK.
- Define a separate authentication flow suitable for an external MCP client. The existing dashboard OAuth fragment session is not reused as-is.
- Support origin-independent authenticated MCP requests; do not apply GitHub Pages CORS assumptions to the MCP endpoint.
- Add rate limits, request-size limits, no-store responses, and structured audit events without secrets.

### Stage 2 — Asynchronous cloud task lifecycle

- Define MCP tools for submitting a bounded task and checking its status/result.
- Correlate each task with a unique request ID and a GitHub Actions run ID.
- Add a durable, expiring task/result store or a signed callback mechanism. Do not assume a workflow-dispatch HTTP 204 response contains the run ID.
- Return only sanitized report data and a screenshot reference/result that the MCP client can actually retrieve.
- Handle queued, in-progress, completed, failed, cancelled, and expired states distinctly.

### Stage 3 — Tool contract

Initial cloud-safe tools:
- `browser_status`: service readiness and outstanding task status; no secret or profile disclosure.
- `browser_open`: create a cloud task/session identifier (not a persistent local profile).
- `browser_navigate`: submit a validated navigation task.
- `browser_snapshot`: retrieve a completed task's sanitized page snapshot.
- `browser_accessibility_snapshot`: retrieve a bounded accessibility representation.
- `browser_links`: retrieve sanitized HTTP(S) links.
- `browser_screenshot`: retrieve a screenshot or expiring artifact reference.
- `browser_wait`: wait for a bounded selector condition.
- `browser_run_steps`: submit a bounded, ordered task plan.
- `browser_close`: close/expire the cloud task context.

These are remote cloud equivalents; they do not imply that a persistent browser remains open between GitHub Actions runs.

### Stage 4 — Controlled interactions

- Keep click/fill disabled in the default cloud workflow.
- Design an independent approval record bound to the exact task ID, action list, target origin, expiry, and authenticated user.
- Require approval outside model-generated task JSON.
- Add dedicated tests for replay, expiry, changed task payload, cross-user access, and unsafe navigation.
- Do not claim full interactive support until this approval boundary is implemented and tested.

### Stage 5 — Validation and deployment

- Unit-test MCP protocol negotiation, auth, task validation, correlation, polling, result sanitization, and approval enforcement.
- Run the existing root `npm run check` and dispatch-worker tests unchanged.
- Deploy to a separate staging Worker route first; do not replace the production mobile dispatcher during validation.
- Connect the remote endpoint to ChatGPT only after the endpoint, authentication, and client compatibility have been verified.

## Open deployment prerequisites

Before production deployment, confirm the authentication method and provision only the required secrets/storage bindings. Never ask the user to paste secrets into chat. Any GitHub App permission changes or Cloudflare secret/binding setup must be performed through the appropriate secure settings interface.
