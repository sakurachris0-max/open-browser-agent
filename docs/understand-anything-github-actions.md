# Understand Anything in GitHub Actions

This repository includes a manual GitHub Actions workflow that checks out the upstream
[Egonex-AI/Understand-Anything](https://github.com/Egonex-AI/Understand-Anything)
project, installs its pinned pnpm dependencies, builds it, and runs its upstream tests.

## Run it

1. Open this repository on GitHub.
2. Select **Actions**.
3. Select **Install and verify Understand Anything**.
4. Select **Run workflow** on the `main` branch.

The workflow runs on a GitHub-hosted Ubuntu runner and needs no repository secrets,
Claude subscription, Anthropic key, or OpenAI API key.

## What this does and does not do

- It installs the upstream source and dependencies in the isolated GitHub Actions runner.
- It verifies that the upstream project builds and its test suite passes.
- It does not install a persistent desktop/IDE agent into this ChatGPT conversation.
- It does not generate `.ua/knowledge-graph.json`: upstream graph generation is performed by
  its agent skills when invoked from a supported agent client with a model provider.
- The GitHub-hosted runner is temporary; its installed dependencies disappear after the run.
- This workflow does not expose a local Ollama instance on the user's laptop to GitHub Actions.
  Ollama can remain the local model provider for a supported local agent client.

## Why the workflow is manual

A full codebase analysis can consume substantial model resources. The workflow therefore
only installs, builds, and tests the upstream tool; it does not unexpectedly start an
LLM analysis or incur model-provider costs.

## Upstream

- Project: https://github.com/Egonex-AI/Understand-Anything
- License: MIT (verify upstream license before redistributing modified copies)
