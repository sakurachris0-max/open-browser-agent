# Browser Use isolated evaluation

This directory evaluates Browser Use without changing the existing Playwright/MCP runtime.

## Scope

- Pinned dependency: `browser-use==1.0.9`
- Local Chromium only: `Browser("chromium")`
- Local Ollama through its OpenAI-compatible endpoint
- A tiny local fixture site; no third-party accounts, credentials, or form submission
- Three manual agent tasks: inspect a page, follow an internal link, and fill (but never submit) a test form

This is an experiment, not a production integration. It does not change the root package, server, MCP tools, current workflows, or production deployment.

## Requirements

- Python 3.11+
- Ollama running locally
- A model pulled in Ollama (default: `qwen2.5:7b`; change with `OLLAMA_MODEL`)
- A locally installed Chromium/Chrome supported by Browser Use

## Setup

From this directory:

```bash
python -m venv .venv
# Windows PowerShell: .venv\\Scripts\\Activate.ps1
# macOS/Linux: source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Check the installation:

```bash
python run_eval.py --preflight
```

Run the three live local-browser tests:

```bash
python run_eval.py
```

Optional environment variables:

- `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434/v1`)
- `OLLAMA_MODEL` (default `qwen2.5:7b`)

The runner serves only the static files in `fixture/` on loopback port 8765. Browser Use is configured to allow only `127.0.0.1`; IP blocking is disabled only because the test fixture is loopback-hosted. The form test explicitly forbids clicking Submit. Do not add credentials or external destinations to this experiment.

## Evaluation criteria

Record for each task: completion, final answer quality, elapsed time, Ollama model, and any browser/runtime errors. A successful package import or CI preflight is not evidence that the live agent tasks pass. Live tasks require a working local Ollama model and a compatible local Chromium installation.

## Safety boundary

Browser Use runs model-generated Python in a persistent REPL. Domain allowlists are guardrails, not a security sandbox. Keep this experiment on a trusted local machine; do not expose its browser debugging port or pass secrets to the model. Never run it against logged-in customer, payment, email, or publishing accounts.
