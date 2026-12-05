# NVIDIA NeMo Relay — NEO integration

## Status and scope

This integration adds an opt-in NeMo Relay agent scope around NEO AI Gateway mission execution and documents the local Codex CLI integration. It is deliberately disabled by default. No production service, deployment workflow, credential, identity policy, wallet operation, financial workflow, or approval gate is changed.

NeMo Relay is an instrumentation/runtime layer. It does not replace NEO AI Relay, NEO Router, NEO policy enforcement, or human approval.

## Version and prerequisites

- Node.js 24.13.1 or newer for the Node binding.
- Pin the Node binding to `nemo-relay-node@1.0.0` (NVIDIA's documented stable package version in the current Node.js API reference).
- Install the CLI separately in the developer's local environment using NVIDIA's official installer.

## Application runtime

Install the SDK in the NEO repository:

```powershell
npm install --save-exact nemo-relay-node@1.0.0
```

The gateway adapter is opt-in. Set `NEO_NEMO_RELAY_ENABLED=true` only in a local development or explicitly approved non-production environment. When disabled or unset, NEO executes the existing router path without importing NeMo Relay. When enabled, each authenticated `/api/ai/execute` operation is wrapped in a NeMo Relay agent scope.

The wrapper intentionally does not attach prompts, responses, user identifiers, tool arguments, provider credentials, or mission payloads to Relay metadata. It does not alter the router's `approved` flag or its existing `awaiting_approval` / `blocked` behavior.

## Developer CLI and Codex integration

Install the NeMo Relay CLI using NVIDIA's verified Windows PowerShell installer:

```powershell
irm https://raw.githubusercontent.com/NVIDIA/NeMo-Relay/main/install.ps1 | iex
nemo-relay --version
nemo-relay install codex
```

The CLI installer verifies the downloaded release checksum. The Codex integration is a developer-machine operation and is not installed by a repository commit or a server deployment. Review the resulting local Codex configuration before using it with sensitive repositories.

## Verification

Run the focused adapter tests:

```powershell
node --test server/neo-router/nemo-relay.test.mjs
```

After installing the SDK, validate the package import and run the existing NEO Router test suite. Keep `NEO_NEMO_RELAY_ENABLED` unset until a maintainer has reviewed the PR and separately authorized a non-production runtime test.

## Security and release gates

- Relay scopes are observational only in this initial integration.
- No payload export or external telemetry sink is configured.
- Do not enable full-payload capture.
- No production environment variable or deployment setting is changed by this PR.
- No secrets are added to source control.
- The PR must be reviewed and merged by NEO maintainers before this code becomes canonical.
- No merge or deployment is authorized by this task.

## References

- [NVIDIA NeMo Relay installation](https://docs.nvidia.com/nemo/relay/getting-started/installation)
- [NVIDIA NeMo Relay Node.js quick start](https://docs.nvidia.com/nemo/relay/getting-started/quick-start/nodejs)
- [NVIDIA NeMo Relay CLI and Codex integration](https://docs.nvidia.com/nemo/relay/getting-started/installation)
