# Android Bridge – local API (MVP)

The app exposes an HTTP API on `127.0.0.1:8765` only. Do not bind it to `0.0.0.0`.

## Endpoints

- `GET /ping`: minimal health check; intentionally unauthenticated.
- `GET /state`: requires `Authorization: Bearer <session-token>`; reports whether the Accessibility service is connected.
- `GET /browser`: requires the same Bearer token; reads only the foreground Chrome package and Chrome's address-bar node. It returns the origin (scheme + host + non-default port), never the path, query, fragment, page body, form fields, or page title.
- `POST /open`: requires the Bearer token and accepts a JSON body containing an HTTPS URL. This is a navigation action and should only be called on explicit user request.
- `POST /cloud-session`: requires the Bearer token plus the exact GitHub Pages Origin. Accepts only the encrypted short-lived OAuth session and keeps it in process memory for at most 10 minutes.
- `GET /cloud-session`: requires the Bearer token and no browser Origin header. Returns the encrypted session to a local MCP process only.
- `POST /cloud-session/clear`: requires the Bearer token plus the exact GitHub Pages Origin and clears the in-memory session.
- `POST /approval-request`: requires the Bearer token, JSON content type, and no browser Origin. Accepts one `click` or `fill` request with selector, page URL, browser session ID, and the fill value when applicable. Creates a 30-second in-memory request and posts a private Android notification.
- `GET /approval-request/{id}`: requires the Bearer token and no browser Origin. Returns `pending`, `approved`, `denied`, or `expired`. An approved/denied result is consumed by the first status read.
- `OPTIONS /cloud-session` and `/cloud-session/clear`: allow only the exact GitHub Pages origin and the required Authorization/Content-Type headers, including Private Network Access preflight.

## Topology limitation

The Bridge binds to loopback only. A local MCP process can reach it only when that process runs on the same Android device. A desktop MCP process cannot use the phone's `127.0.0.1`; this repository does not currently configure a secure remote tunnel. Also, Playwright's local Chromium browser path is not supported by the current Android/Termux setup. The approval protocol is therefore not yet an end-to-end Android browser-control workflow. Do not treat it as production-ready until an Android Accessibility browser adapter or a separately secured remote Bridge transport is implemented and tested.

## Local verification on Android

Keep the Bridge app running and use Termux:

```sh
read -s TOKEN
echo
curl -sS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8765/browser
unset TOKEN
```

Paste the session token only at the hidden prompt. Do not put it directly in shell history or share it in screenshots.

## Privacy and exposure boundary

- The HTTP listener is loopback-only.
- The cloud OAuth handoff accepts browser writes only from `https://sakurachris0-max.github.io`; no wildcard CORS is used.
- Browser JavaScript cannot read `GET /cloud-session`; that route rejects requests carrying an Origin header.
- The encrypted GitHub session is held only in RAM, expires after 10 minutes, and is cleared when the Bridge service stops or its Bearer token rotates.
- Every endpoint except `/ping` requires the random session Bearer token.
- Approval requests expire after 30 seconds, are held only in RAM, and are cleared when the Bridge service stops or its Bearer token rotates.
- The notification does not reveal the entered value on the lock screen. Opening the Bridge app shows the page URL, action, selector, and exact fill value before the user chooses one-time approval or denial.
- Approval status is single-consumer: the first authenticated MCP status read consumes an approved/denied result.
- Native approval requires Android notification permission; if notifications are disabled, the Bridge rejects the request.
- Browser inspection is restricted to Google Chrome (`com.android.chrome`).
- The current snapshot is metadata-only. It does not collect page text or interact with page controls.
- URL paths and query parameters can contain account identifiers or secrets, so only the origin is returned.
- Do not expose this service through a public tunnel until an additional edge-authentication layer (for example Cloudflare Access) is configured and independently verified.
- Do not use this MVP for payments, account changes, message sending, publishing, deletion, or other irreversible actions.

## Current limitations

This Bridge does not itself perform DOM clicks or typing. It provides the native human-confirmation channel used by the local MCP Playwright process; browser interaction still requires the separate `OBA_ALLOW_INTERACTIONS=true` gate and a one-time permit issued only after the user confirms in the Android app. Device-level notification delivery and real-device end-to-end testing remain outstanding.
