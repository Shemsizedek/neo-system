# NEO AI Gateway — Render deploy plan (review before applying)

Status: **plan only**. Nothing here has been deployed. Applying it creates a Render service and needs the owner's approval.

## What it deploys
`server/neo-router/ai-gateway-start.mjs` as a Render web service, free plan, manual deploys, health check `/health`.
Runs in standalone mode (no Google Cloud project): thread/handoff/Muse-project endpoints return 503, provider telemetry is in memory
(see `docs/NEO-NODE-RUNBOOK.md`; requires PR #1496).

## Known limits to accept first
- Free web services sleep after inactivity and cold-start, so this is **not 24/7** on the free plan. A paid always-on plan is a spending decision for the owner.
- Free instances have no persistent disk; nothing durable is stored in standalone mode.
- Render-hosted Ollama is not practical on the free plan; local inference stays on your own node.

## Apply steps (owner)
1. Merge #1496 (standalone mode) and #1495 (Cloudflare-free routing).
2. Render dashboard → New → Blueprint → this repo → blueprint path `deploy/neo-ai-gateway-render/render.yaml`.
3. Enter secret values in the dashboard: `NEO_PASS_JWT_SECRET`, and `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` if wanted. Set model names explicitly.
4. Deploy manually, then verify: `/health` returns `"ok":true`; `/api/ai/execute` without a token returns 401.
5. Monitor Render logs and `/health` provider status before relying on it.

## Not verified
No Render resource was created. Provider connectivity, cold-start behavior and uptime are untested.
