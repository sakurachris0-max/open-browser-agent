# Agent instructions

## Project intent
Build an independent, self-hostable browser automation agent as a free/local-first alternative to hosted browser automation. This repository is not a TinyFish fork and must not claim parity with proprietary hosted functionality.

## Engineering constraints
- TypeScript, Node.js 20+, Playwright, MCP.
- Keep browser execution local by default. Do not add paid cloud dependencies or require API keys for the local browser-control core.
- Do not commit browser profiles, cookies, credentials, tokens, private-site screenshots, or environment files.
- Restrict navigation to HTTP(S); reject embedded URL credentials.
- Never add CAPTCHA bypass, stealth/evasion, credential theft, or access-control bypass features.
- Sensitive actions (payments, account changes, sending messages, deleting data) must gain explicit approval gates before implementation.
- Preserve user control: document when browser actions can use the user's persistent login session.

## Development workflow
1. Inspect existing code and keep changes minimal.
2. Add or update tests for behavior changes.
3. Run npm run check before marking work complete.
4. Report actual test output; never claim CI passed unless a successful GitHub Actions run is visible.
5. Update README and docs when capabilities or configuration change.

## Current MVP
The MCP server exposes local Chromium lifecycle, HTTP(S) navigation, page text and accessibility snapshots, CSS selector click/fill/wait, link extraction, screenshots, status, close, and a bounded sequential step runner. The assistant/client provides the planning loop; there is not yet a built-in LLM planner or hosted browser service.

## REA
REA (Reverse Engineer Anything) is an optional, separate local tool. Do not treat the REA skill as an installed MCP server. Follow the official instructions in docs/rea-setup.md; never run setup or install analysis engines without explicit user approval on the target machine.
