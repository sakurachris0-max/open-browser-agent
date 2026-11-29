# ChatGPT-Centered Workspace Architecture

## Purpose

Coordinate the two independent repositories as one development program while preserving their separate responsibilities and release lifecycles.

## System boundaries

- **ChatGPT:** primary planning, code review, task decomposition, and supported GitHub operations through the connected write-enabled integration. A ChatGPT subscription is not an API credential and does not provide unattended model calls to GitHub Actions.
- **Open Browser Agent:** browser automation infrastructure (Playwright + MCP), local persistent browser sessions, and explicitly read-only ephemeral GitHub Actions browser inspections.
- **VideoForge (videogen-independent-studio):** independent video project/editor application. It must remain a separate application and repository; do not merge its source tree into Open Browser Agent.
- **GitHub Actions:** deterministic CI and explicitly triggered cloud tasks. It is not a persistent agent runtime and must not assume this ChatGPT conversation is callable as an API.
- **Optional local runtime:** Goose + Ollama and Understand Anything remain separate optional tools; neither is required for ChatGPT-led repository work.

## Current verified baseline (2026-11-26)

### Open Browser Agent
- Public repository, default branch `main`.
- TypeScript, Node.js 20+, Playwright, MCP.
- Local browser-control MVP and a manually triggered read-only cloud browser workflow exist.
- Mobile dashboard and optional Cloudflare dispatch-worker path exist.
- CI includes build/tests, dispatch-worker tests, dashboard smoke test, and cloud-browser script checks.
- Latest observed `main` CI run on 2026-11-25 completed successfully.
- Understand Anything setup workflow completed successfully in GitHub Actions; this verifies an ephemeral runner build/test only, not a persistent installation on the user's PC and not a generated knowledge graph.

### VideoForge
- Private repository, default branch `main`, version `0.12.0`.
- React + Vite browser editor with local project metadata, IndexedDB media storage, storyboard, scene editing, aspect-ratio preview, and SRT export.
- Project JSON backup/restore excludes binary media; projects are not cloud-synced.
- Provider adapters, backend persistence, generation jobs, TTS/video generation, and MP4 rendering remain unimplemented.
- Latest observed `main` CI run on 2026-11-25 completed successfully.

## Integration principles

1. Keep repository ownership and release lifecycles separate.
2. Integrate through documented APIs/contracts only; do not couple private implementation details.
3. Prefer feature branches and pull requests for substantive changes; do not push directly to `main`.
4. Inspect existing files before edits and run the repository's prescribed checks.
5. Do not commit tokens, API keys, browser profiles, cookies, private screenshots, or environment files.
6. Browser automation remains read-only by default. Payments, sending messages, account changes, deletion, and other consequential actions require explicit user approval.
7. Do not claim a workflow, deployment, installation, or generation succeeded without direct evidence from its runtime.

## Recommended development sequence

1. Stabilize and verify the Open Browser Agent browser workflow and its security boundary.
2. Define VideoForge's provider adapter and job-state contracts before implementing generation.
3. Add a backend/API and persistent project storage to VideoForge.
4. Add one provider adapter at a time, with explicit configuration, cost visibility, retries, and failure states.
5. Add a rendering/export pipeline and end-to-end tests.
6. Only then connect approved browser-based research/operations to the VideoForge workflow; browser automation must not substitute for undocumented provider APIs.

## Non-goals

- No cloning of proprietary VideoGen or TinyFish code, private APIs, prompts, or backend behavior.
- No assumption that ChatGPT itself is an unattended API endpoint.
- No merging of the two repositories into a monorepo without a separate explicit architectural decision.
