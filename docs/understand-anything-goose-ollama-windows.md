# Understand Anything with Goose + Ollama (Windows)

## Verified integration path

Understand Anything publishes standard Agent Skills. Its official Windows installer supports the `codex` target and places the skills in `%USERPROFILE%\.agents\skills`. Current Goose documentation says Goose discovers Agent Skills from the same global directory. This makes the skills usable in Goose without installing Claude Code or using an Anthropic account.

- Upstream project and installer: https://github.com/Egonex-AI/Understand-Anything
- Goose Agent Skills documentation: https://goose-docs.ai/docs/guides/context-engineering/using-skills/
- Goose Ollama provider documentation: https://goose-docs.ai/docs/getting-started/providers/
- Goose Windows config path: `%APPDATA%\Block\goose\config\config.yaml`

## 1. Install the skills (one PowerShell command)

Open PowerShell on the Windows laptop and run:

```powershell
irm https://raw.githubusercontent.com/sakurachris0-max/open-browser-agent/main/scripts/install-understand-anything-goose.ps1 | iex
```

The script:
- downloads the official Understand Anything installer to a temporary file;
- runs its documented `codex` skills installation mode, which is compatible with Goose's shared `.agents/skills` discovery path;
- verifies all nine skill entry points;
- checks whether Ollama and Goose commands are available;
- does not change Goose's model/provider configuration;
- does not download models, expose Ollama to the network, or run codebase analysis.

The upstream installer uses junctions and refuses to overwrite real directories/files. If a name collision exists, stop and inspect it rather than deleting anything.

## 2. Confirm Ollama without downloading anything

In PowerShell:

```powershell
ollama --version
ollama list
```

The script also runs these checks when Ollama is on PATH. Do not download another model until the existing model list and laptop RAM/VRAM are known.

Goose needs a model with tool-calling support for its extensions. A chat-only model may respond to text but fail to run the skill's shell/file tools. Check the current model against Ollama's tool-capable catalogue: https://ollama.com/search?c=tools.

## 3. Confirm Goose uses Ollama

In Goose Desktop:

1. Open **Settings → Models**.
2. Confirm the provider is **Ollama**.
3. Use the local endpoint `http://localhost:11434` if asked.
4. Select a model already shown by `ollama list` and known to support tool calling.
5. Open **Extensions** and confirm the built-in **Skills** extension is enabled.
6. Restart Goose Desktop after installing the skills.

Do not change a working provider or model blindly. This guide does not overwrite existing Goose settings.

## 4. Verify the skill discovery

In a new Goose session, enter:

```text
/skills
```

Confirm these skills are listed: `understand`, `understand-chat`, `understand-dashboard`, `understand-diff`, `understand-domain`, `understand-explain`, `understand-figma`, `understand-knowledge`, and `understand-onboard`.

Then explicitly request a first analysis:

```text
Use the understand skill to analyze this repository in German. Start with a pre-flight check, report the files and estimated work, then generate the knowledge graph. Do not modify application source files.
```

Run this in Goose with the repository folder opened as its working directory. The first analysis may be compute-intensive; Ollama runs locally, but performance depends on the installed model and available RAM/VRAM.

## 5. Verify generated output

A successful first analysis should create:

- `.ua/knowledge-graph.json`
- dashboard assets/data as defined by the upstream version

If this repository already contains a legacy `.understand-anything/` data directory, upstream keeps using it. Verify the actual path reported by the skill. Do not commit generated graph data until you decide whether it is useful to share; inspect it for private paths or source-derived information first.

## Important boundary

This installs Understand Anything skills for the **local Goose + Ollama workspace**. It does not turn this ChatGPT conversation into a local Goose process or add a native Understand Anything plugin to ChatGPT. ChatGPT remains the primary assistant in this conversation; Goose is the local execution client that can access the laptop's files and Ollama model.
