# NEO Node Runbook — standalone AI Gateway on any Linux host

Goal: run a NEO AI Gateway node with no Cloudflare and no Google Cloud dependency, on any host you control
(a VPS, a home server, Render, or a browser-based Linux workstation such as OnWorks if you choose to use one).
This document lists environment variable **names only**. Never commit values.

## What a standalone node does
- Serves `/health`, `/api/ai/providers` and `/api/ai/execute` (NEOpass JWT required for the latter two).
- Routes across whichever providers are configured, with failover and a circuit breaker.
- Uses local Ollama as the last-resort and edge/IoT/resilience provider when `OLLAMA_BASE_URL` and `OLLAMA_MODEL` are set.
- Without `GCP_PROJECT_ID`/`GOOGLE_CLOUD_PROJECT`, durable thread/handoff/Muse-project stores are off:
  those endpoints answer 503 and provider telemetry stays in memory. Set a GCP project to restore them.

## Requirements
Node 22+ (24 preferred), git, and optionally Ollama for local inference.

## Environment variables (names only)
| Name | Required | Purpose |
|---|---|---|
| `NEO_PASS_JWT_SECRET` | yes | Verifies NEOpass tokens |
| `NEO_PASS_JWT_ISSUER` | no (default `neo-pass`) | Token issuer |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | optional | Claude provider |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | optional | OpenAI provider |
| `XAI_API_KEY`, `GEMINI_API_KEY` | optional | Other providers |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | optional | Local inference (e.g. `http://127.0.0.1:11434`) |
| `HOST`, `PORT` | no (default `0.0.0.0`, `8080`) | Bind address |

Put them in `.env.node` (git-ignored; do not commit) or your host's secret store. Verify model names yourself.

## Steps
1. `git clone https://github.com/Shemsizedek/neo-system && cd neo-system`
2. (Optional) install Ollama and pull a small model, then set `OLLAMA_BASE_URL` / `OLLAMA_MODEL`.
3. Create `.env.node` with the names above.
4. `./scripts/neo-node-start.sh`
5. Verify: `curl -s http://127.0.0.1:8080/health` returns `"ok":true`. `/api/ai/execute` without a token must return 401.
6. Keep it running: `systemd`, `pm2`, or your host's process manager.

## Hosting notes
- Exposing the node publicly needs inbound HTTP and a TLS-terminating proxy; verify your host allows both.
- Treat any shared or browser-based VM as untrusted for secrets: prefer a host whose secret store you control.
- Browser-based free workstations (including OnWorks) are unverified here for uptime, session limits and inbound access.
  Do not rely on one for 24/7 operation until you have tested it.

## Not claimed
This runbook was verified only by booting the gateway locally with a test secret and probing `/health` and the 401 paths.
No live deployment, provider connectivity or 24/7 uptime has been verified.
