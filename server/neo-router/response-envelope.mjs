export const ENVELOPE_VERSION = 'neo-ai-response-v1'

const finiteNumber = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null)

function firstNumber(...values) {
  for (const value of values) {
    const number = finiteNumber(value)
    if (number !== null) return number
  }
  return null
}

/**
 * Normalize token usage across provider response shapes without trusting or
 * forwarding the raw provider body. Returns null when no usage is reported.
 *
 * Shapes covered: Anthropic Messages, OpenAI/xAI/Meta Muse Responses,
 * OpenAI-compatible chat completions (Meta Llama), Gemini generateContent,
 * and Cloudflare Workers AI.
 */
export function extractUsage(raw) {
  if (!raw || typeof raw !== 'object') return null

  const usage = raw.usage ?? raw.result?.usage
  const gemini = raw.usageMetadata

  const inputTokens = firstNumber(usage?.input_tokens, usage?.prompt_tokens, gemini?.promptTokenCount)
  const outputTokens = firstNumber(usage?.output_tokens, usage?.completion_tokens, gemini?.candidatesTokenCount)
  let totalTokens = firstNumber(usage?.total_tokens, gemini?.totalTokenCount)

  if (inputTokens === null && outputTokens === null && totalTokens === null) return null
  if (totalTokens === null && inputTokens !== null && outputTokens !== null) totalTokens = inputTokens + outputTokens

  return { inputTokens, outputTokens, totalTokens }
}

/** Return a copy of a provider result that never carries the raw provider body. */
export function sanitizeProviderResult(result) {
  if (!result || typeof result !== 'object') return result
  const { raw: _raw, ...safe } = result
  return safe
}

/**
 * Wrap a router.execute() outcome in the provider-neutral NEO response envelope.
 * - Always adds requestId, timestamp and latency so every attempt is auditable.
 * - On completion also adds normalized usage and provenance, and strips `raw`.
 * - Existing result fields (text, responseId, provider, model) are preserved so
 *   conversation storage and current clients keep working.
 */
export function buildExecutionEnvelope(outcome, { requestId, startedAt, finishedAt }) {
  const latencyMs = Math.max(0, Math.trunc(finishedAt - startedAt))
  const envelope = {
    version: ENVELOPE_VERSION,
    requestId,
    timestamp: new Date(finishedAt).toISOString(),
    latencyMs,
  }

  if (outcome?.status !== 'completed') {
    return { ...outcome, envelope }
  }

  const result = sanitizeProviderResult(outcome.result)
  const failures = Array.isArray(outcome.failures) ? outcome.failures : []

  return {
    ...outcome,
    result,
    envelope: {
      ...envelope,
      usage: extractUsage(outcome.result?.raw),
      provenance: {
        service: 'neo-ai-gateway',
        route: outcome.route ?? null,
        provider: result?.provider ?? outcome.route ?? null,
        model: result?.model ?? null,
        fallbackUsed: failures.length > 0,
        failedProviders: failures.map((failure) => failure.provider).filter((value) => typeof value === 'string'),
      },
    },
  }
}
