# Understand Anything in GitHub Actions

This repository includes a GitHub Actions workflow that checks out the upstream
[Egonex-AI/Understand-Anything](https://github.com/Egonex-AI/Understand-Anything)
project, installs its pinned pnpm dependencies, runs lint, builds it, and runs the upstream
JavaScript and Python test suites.

The workflow runs automatically when its workflow or this guide changes in a pull request
or on `main`. It can also be started manually.

## Run it manually

1. Open this repository on GitHub.
2. Select **Actions**.
3. Select **Install and verify Understand Anything**.
4. Select **Run workflow** on the `main` branch.

The workflow runs on a GitHub-hosted Ubuntu runner and needs no repository secrets,
Claude subscription, Anthropic key, or OpenAI API key.

## What this does and does not do

- It installs the upstream source and dependencies in the isolated GitHub Actions runner.
- It verifies lint, build, core-package tests, upstream tests, and Python helper tests.
- It does not install a persistent desktop/IDE agent into this ChatGPT conversation.
- It does not generate `.ua/knowledge-graph.json`: upstream graph generation is performed by
  its agent skills when invoked from a supported agent client with a model provider.
- The GitHub-hosted runner is temporary; its installed dependencies disappear after the run.
- This workflow does not expose a local Ollama instance on the user's laptop to GitHub Actions.
  Ollama can remain the local model provider for a supported local agent client.

## Why graph generation is not automatic

A full codebase analysis can consume substantial model resources. The workflow therefore
only installs, builds, and tests the upstream tool; it does not unexpectedly start an
LLM analysis or incur model-provider costs.

## Upstream

- Project: https://github.com/Egonex-AI/Understand-Anything
- License: MIT (verify upstream license before redistributing modified copies)
