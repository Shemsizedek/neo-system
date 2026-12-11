# NEO AI Gateway — Cloudflare-free default routing

NEO stays decentralized and provider-neutral. The AI gateway no longer routes to, or instantiates, Cloudflare Workers AI by default.

- `server/neo-router/router.mjs`: `cloudflare` removed from every default route. `edge`, `internet-of-things` and `resilience` now route to local inference (`ollama`) first, then hosted providers. `ollama` is also the last-resort fallback on text capabilities.
- `server/neo-router/providers.mjs`: `providersFromEnv` no longer builds a Cloudflare adapter, so `CLOUDFLARE_*` variables are ignored. `createCloudflareWorkersAIAdapter` remains exported (no breaking removal) but is opt-in only: a caller must inject it and custom routes explicitly.
- `server/neo-router/policy.mjs`: the edge / IoT / resilience / low-latency roles belong to `ollama`.
- `ollama` only participates when `OLLAMA_BASE_URL` and `OLLAMA_MODEL` are set. Without a local model, those capabilities fall through to the hosted providers.

Not changed here (needs your review): the `cloudflare/` Workers directories, `services/neo-discord/adapters/cloudflare`, and the repo's Cloudflare Workers Builds GitHub integration, which produces the failing `Workers Builds:*` checks. Disconnecting that integration is a Cloudflare/GitHub settings change.
