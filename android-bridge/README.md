# ChatGPT Android Bridge (Android MVP)

This directory contains the native Android bridge app that will expose a narrowly scoped local HTTP API to a Cloudflare Tunnel and a ChatGPT Action/OpenAPI schema.

## Security model

- The HTTP listener binds only to `127.0.0.1:8765`; it must never bind to `0.0.0.0`.
- Every request except `/ping` requires a non-empty bearer token. An empty token is a startup error (fail closed).
- The tunnel is a separate process and must target `http://localhost:8765`.
- Do not expose the listener directly to a LAN or public interface.
- Browser actions are restricted to the foreground browser package and must validate the current screen generation before acting.
- Password, one-time-code, payment, authentication, and card fields must be redacted from snapshots.
- No clipboard fallback is allowed for text entry.
- Sending messages, submitting forms, payments, purchases, account changes, publishing, and deletion are outside the MVP and require separate explicit approval gates before implementation.
- Requests and responses must never log bearer tokens, page text, or typed values.
- The encrypted GitHub OAuth session handoff is loopback-only, held in memory for at most 10 minutes, and cleared when the Bridge service stops or its Bearer token rotates.
- Browser-origin writes are restricted to the exact GitHub Pages origin; the session-read endpoint rejects browser Origin headers.

## Endpoints

- `GET /ping` — minimal health response; no page content.
- `GET /state` — redacted visible accessibility snapshot, authenticated.
- `POST /open` — open a validated HTTPS URL in the allowed browser package, authenticated.
- `POST /cloud-session` — accept the encrypted short-lived GitHub OAuth session from the exact dashboard origin; authenticated.
- `GET /cloud-session` — return the in-memory encrypted session to a local MCP process only; authenticated and no browser Origin allowed.
- `POST /cloud-session/clear` — clear the in-memory session from the exact dashboard origin; authenticated.
### Future endpoints

- `POST /tap` and `POST /type` — later milestones, only after generation-bound node references and per-action safety checks are implemented.

## Build

The project is built by `.github/workflows/android-bridge-build.yml` using a GitHub-hosted Android SDK runner. Debug APKs are CI artifacts only; release signing keys are not stored in the repository.

## Current milestone

M0 establishes the project layout and secure API contract. Accessibility-driven interaction, public tunnel installation, and GPT Actions are separate milestones and must not be described as complete until built and tested. The local dashboard-to-MCP OAuth handoff is implemented in this branch but still requires device/browser validation.