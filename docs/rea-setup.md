# Optional REA setup

REA (Reverse Engineer Anything) is a separate local reverse-engineering tool. It is not a dependency of Open Browser Agent and is not installed into GitHub or ChatGPT by adding this document.

Official project: https://github.com/morluto/rea

## Install for a supported local agent

1. Install Node.js and npm on the machine that will run the agent.
2. From a trusted directory outside the application/repository being analyzed, run:

   `npx rea-agents setup`

3. Select the target agent and analysis provider, review and approve the proposed configuration changes.
4. Restart the target agent and verify that REA MCP tools appear in its tool list.

CLI example:

`npx -y rea-agents@latest analyze-javascript-application /absolute/path/to/app --json`

Optional global install:

`npm install --global rea-agents`

Then run `rea --help`.

## Safety and limits

- REA analyzes targets locally, but tool results are returned to the connected model provider.
- Native binary analysis may require Hopper, Ghidra, IDA or Kuna. JavaScript/Electron inspection can work without a native engine.
- Analyze only software you own or are authorized to inspect.
- Do not send credentials, private binaries or sensitive logs unless permitted.
- A GitHub repository and a ChatGPT skill do not install or activate REA MCP tools. The setup command must run on the machine hosting the supported agent.

See the official REA documentation for current supported agents, platforms and providers.
