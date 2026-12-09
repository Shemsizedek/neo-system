# NEO AI Gateway — response envelope (`neo-ai-response-v1`)

`POST /api/ai/execute` on the NEO AI Gateway (`server/neo-router/ai-gateway-server.mjs`) now returns a provider-neutral envelope alongside the existing router result. The same envelope shape applies whichever provider answered (Anthropic, OpenAI, Meta Muse, xAI, Meta Llama, Gemini, Cloudflare, Ollama), so NEO applications never depend on one vendor's response format.

## Contract

```jsonc
{
  "subjectId": "…",
  "status": "completed",            // or "awaiting_approval" | "blocked"
  "route": "openai",
  "result": { "provider": "openai", "model": "…", "text": "…", "responseId": "…" },
  "failures": [],
  "envelope": {
    "version": "neo-ai-response-v1",
    "requestId": "NEO-REQ-<uuid>",   // generated server-side for every execute call
    "timestamp": "2026-01-01T00:00:00.000Z",
    "latencyMs": 412,
    "usage": { "inputTokens": 12, "outputTokens": 8, "totalTokens": 20 }, // null if the provider reports none
    "provenance": {
      "service": "neo-ai-gateway",
      "route": "openai",
      "provider": "openai",
      "model": "…",
      "fallbackUsed": false,
      "failedProviders": []
    }
  }
}
```

- `awaiting_approval` and `blocked` outcomes carry only `version`, `requestId`, `timestamp`, and `latencyMs`.
- `result.raw` (the provider's full response body) is **no longer returned** to callers. Existing fields (`text`, `responseId`, `provider`, `model`) are unchanged, so conversation storage and current clients are unaffected.
- `usage` is normalized from Anthropic, OpenAI/xAI/Meta Muse (Responses), OpenAI-compatible chat completions, Gemini, and Cloudflare Workers AI shapes.

Implementation: `server/neo-router/response-envelope.mjs`. Tests: `server/neo-router/response-envelope.test.mjs` and `server/neo-router/ai-gateway-server.test.mjs`.

## Not included in this change — needs manual review

`.github/workflows/deploy-ai-gateway-cloud-run.yml` currently wires only `MODEL_API_KEY` (Meta Muse) and `NEO_PASS_JWT_SECRET` into the Cloud Run service. The `anthropic` and `openai` adapters in `providers.mjs` read `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`, so they report as unconfigured in production until those secrets are provisioned in a trusted secret store and added to the deploy step's `--set-secrets`. Per `AGENTS.md`, workflow and secret-management changes require separate manual review and were intentionally left out of this change.

Also worth confirming against the provider's current documentation: the default model identifiers in `providers.mjs` and `.env.example` (for example the Anthropic default). Setting `ANTHROPIC_MODEL` and `OPENAI_MODEL` explicitly avoids depending on those defaults.
