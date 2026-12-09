import assert from 'node:assert/strict'
import test from 'node:test'
import { ENVELOPE_VERSION, buildExecutionEnvelope, extractUsage, sanitizeProviderResult } from './response-envelope.mjs'

const timing = { requestId: 'NEO-REQ-test', startedAt: 1_000, finishedAt: 1_250 }

test('extractUsage normalizes every supported provider shape', () => {
  assert.deepEqual(extractUsage({ usage: { input_tokens: 10, output_tokens: 5 } }), { inputTokens: 10, outputTokens: 5, totalTokens: 15 })
  assert.deepEqual(extractUsage({ usage: { input_tokens: 10, output_tokens: 5, total_tokens: 99 } }), { inputTokens: 10, outputTokens: 5, totalTokens: 99 })
  assert.deepEqual(extractUsage({ usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }), { inputTokens: 7, outputTokens: 3, totalTokens: 10 })
  assert.deepEqual(extractUsage({ usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 6, totalTokenCount: 10 } }), { inputTokens: 4, outputTokens: 6, totalTokens: 10 })
  assert.deepEqual(extractUsage({ result: { usage: { prompt_tokens: 2, completion_tokens: 2 } } }), { inputTokens: 2, outputTokens: 2, totalTokens: 4 })
})

test('extractUsage returns null for missing, malformed, or non-numeric usage', () => {
  assert.equal(extractUsage(undefined), null)
  assert.equal(extractUsage(null), null)
  assert.equal(extractUsage('text'), null)
  assert.equal(extractUsage({}), null)
  assert.equal(extractUsage({ usage: { input_tokens: 'ten', output_tokens: -1 } }), null)
  assert.equal(extractUsage({ usage: { input_tokens: Number.NaN } }), null)
})

test('sanitizeProviderResult removes the raw provider body and keeps safe fields', () => {
  const safe = sanitizeProviderResult({ provider: 'openai', model: 'gpt-5', text: 'hi', responseId: 'resp_1', raw: { id: 'secret-provider-body' } })
  assert.equal('raw' in safe, false)
  assert.deepEqual(safe, { provider: 'openai', model: 'gpt-5', text: 'hi', responseId: 'resp_1' })
  assert.equal(sanitizeProviderResult(undefined), undefined)
})

test('completed outcomes gain request id, latency, usage, and provenance without raw', () => {
  const outcome = {
    status: 'completed',
    route: 'openai',
    failures: [{ provider: 'anthropic', message: 'anthropic unavailable' }],
    result: { provider: 'openai', model: 'gpt-5', text: 'answer', responseId: 'resp_9', raw: { usage: { input_tokens: 12, output_tokens: 8 } } },
  }
  const shaped = buildExecutionEnvelope(outcome, timing)

  assert.equal(shaped.status, 'completed')
  assert.equal(shaped.result.text, 'answer')
  assert.equal(shaped.result.responseId, 'resp_9')
  assert.equal('raw' in shaped.result, false)
  assert.equal(shaped.envelope.version, ENVELOPE_VERSION)
  assert.equal(shaped.envelope.requestId, 'NEO-REQ-test')
  assert.equal(shaped.envelope.latencyMs, 250)
  assert.equal(shaped.envelope.timestamp, new Date(1_250).toISOString())
  assert.deepEqual(shaped.envelope.usage, { inputTokens: 12, outputTokens: 8, totalTokens: 20 })
  assert.deepEqual(shaped.envelope.provenance, {
    service: 'neo-ai-gateway',
    route: 'openai',
    provider: 'openai',
    model: 'gpt-5',
    fallbackUsed: true,
    failedProviders: ['anthropic'],
  })
  assert.equal('raw' in outcome.result, true, 'input outcome must not be mutated')
})

test('non-completed outcomes keep their status and only gain the base envelope', () => {
  for (const status of ['awaiting_approval', 'blocked']) {
    const shaped = buildExecutionEnvelope({ status, missionId: 'M-1' }, timing)
    assert.equal(shaped.status, status)
    assert.equal(shaped.missionId, 'M-1')
    assert.deepEqual(Object.keys(shaped.envelope).sort(), ['latencyMs', 'requestId', 'timestamp', 'version'])
  }
})

test('latency never goes negative and fallbackUsed is false on a clean first-hop success', () => {
  const shaped = buildExecutionEnvelope(
    { status: 'completed', route: 'gemini', failures: [], result: { provider: 'gemini', text: 'ok' } },
    { requestId: 'NEO-REQ-clock', startedAt: 5_000, finishedAt: 4_000 },
  )
  assert.equal(shaped.envelope.latencyMs, 0)
  assert.equal(shaped.envelope.provenance.fallbackUsed, false)
  assert.deepEqual(shaped.envelope.provenance.failedProviders, [])
  assert.equal(shaped.envelope.usage, null)
})
