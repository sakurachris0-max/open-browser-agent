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
- The Bridge does not itself tap or type in Android apps. It provides a native, one-time confirmation UI for the local MCP Playwright process; every click/fill still requires the separate `OBA_ALLOW_INTERACTIONS=true` gate.
- Requests and responses must never log bearer tokens, page text, or typed values.
- The encrypted GitHub OAuth session handoff is loopback-only, held in memory for at most 10 minutes, and cleared when the Bridge service stops or its Bearer token rotates.
- Browser-origin writes are restricted to the exact GitHub Pages origin; the session-read endpoint rejects browser Origin headers.
- Native approval requests are accepted only from authenticated local processes with no browser Origin header. Each request expires after 30 seconds and is held in RAM only.
- The approval notification is private and generic. Opening the app displays the page origin, action, selector, and exact fill value; the user must tap one-time approval or denial.
- Android notification permission is required. If notifications are disabled, the Bridge rejects approval requests.

## Endpoints

- `GET /ping` — minimal health response; no page content.
- `GET /state` — redacted visible accessibility snapshot, authenticated.
- `POST /open` — open a validated HTTPS URL in the allowed browser package, authenticated.
- `POST /cloud-session` — accept the encrypted short-lived GitHub OAuth session from the exact dashboard origin; authenticated.
- `GET /cloud-session` — return the in-memory encrypted session to a local MCP process only; authenticated and no browser Origin allowed.
- `POST /cloud-session/clear` — clear the in-memory session from the exact dashboard origin; authenticated.
- `POST /approval-request` — create a short-lived native user-confirmation request; authenticated and local-process-only.
- `GET /approval-request/{id}` — poll pending/approved/denied/expired state; authenticated and local-process-only. Terminal results are consumed by the first poll.
### Future endpoints

- `POST /tap` and `POST /type` — later milestones, only after generation-bound node references and per-action safety checks are implemented.

## Build

The project is built by `.github/workflows/android-bridge-build.yml` using a GitHub-hosted Android SDK runner. Debug APKs are CI artifacts only; release signing keys are not stored in the repository.

## Current milestone

M0 establishes the project layout and secure API contract. Accessibility-driven interaction, public tunnel installation, and GPT Actions are separate milestones and must not be described as complete until built and tested. The native confirmation handshake is implemented but requires device-level notification testing. The local dashboard-to-MCP OAuth handoff also still requires Android Chrome Private Network Access validation.