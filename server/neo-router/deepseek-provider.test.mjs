import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeepSeekAdapter } from './deepseek-provider.mjs'
import { providersFromEnv } from './providers.mjs'
import { createNeoRouter } from './router.mjs'

test('DeepSeek adapter uses the Responses API with tools explicitly disabled', async () => {
  let request
  const adapter = createDeepSeekAdapter({
    apiKey: 'deepseek-secret',
    allowedSubjectId: 'neo-user-1',
    model: 'deepseek-flash',
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) }
      return {
        ok: true,
        json: async () => ({
          status: 'completed',
          model: 'deepseek-flash',
          output: [{
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'advisory result' }],
          }],
        }),
      }
    },
  })

  const result = await adapter.invoke({ system: 'NEO policy', prompt: 'Review a public fixture', maxTokens: 512 })
  assert.deepEqual(result, { provider: 'deepseek', model: 'deepseek-flash', text: 'advisory result' })
  assert.equal(request.url, 'https://api.deepseek.com/responses')
  assert.equal(request.options.method, 'POST')
  assert.equal(request.options.redirect, 'error')
  assert.equal(request.options.headers.authorization, 'Bearer deepseek-secret')
  assert.equal(request.body.instructions, 'NEO policy')
  assert.equal(request.body.input, 'Review a public fixture')
  assert.equal(request.body.max_output_tokens, 512)
  assert.equal(request.body.tool_choice, 'none')
  assert.equal(Object.hasOwn(request.body, 'tools'), false)
  assert.equal(Object.hasOwn(request.body, 'previous_response_id'), false)
  assert.equal(JSON.stringify(result).includes('deepseek-secret'), false)
  assert.equal(Object.hasOwn(result, 'raw'), false)
})

test('DeepSeek adapter rejects missing credentials, empty prompts, and invalid token bounds', async () => {
  const missing = createDeepSeekAdapter()
  assert.equal(missing.configured, false)
  await assert.rejects(missing.invoke({ prompt: 'hello' }), /DEEPSEEK_API_KEY/)
  const adapter = createDeepSeekAdapter({ apiKey: 'key', allowedSubjectId: 'neo-user-1', fetchImpl: async () => { throw new Error('must not call') } })
  await assert.rejects(adapter.invoke({ prompt: ' ' }), /prompt is required/)
  await assert.rejects(adapter.invoke({ prompt: 'hello', maxTokens: 0 }), /maxTokens/)
  await assert.rejects(adapter.invoke({ prompt: 'hello', maxTokens: 8193 }), /maxTokens/)
})

test('DeepSeek adapter fails closed on HTTP errors, incomplete responses, and empty output', async () => {
  const responses = [
    { ok: false, status: 502, json: async () => ({ error: 'do not expose this body' }) },
    { ok: true, json: async () => ({ status: 'incomplete', output: [] }) },
    { ok: true, json: async () => ({ status: 'completed', output: [] }) },
  ]
  for (const response of responses) {
    const adapter = createDeepSeekAdapter({ apiKey: 'key', allowedSubjectId: 'neo-user-1', fetchImpl: async () => response })
    await assert.rejects(adapter.invoke({ prompt: 'hello' }), error => {
      assert.equal(error.message.includes('do not expose this body'), false)
      return true
    })
  }
})

test('DeepSeek adapter is registered only when the explicit feature flag and key are present', () => {
  assert.equal(providersFromEnv({}).some(provider => provider.id === 'deepseek'), false)
  assert.equal(providersFromEnv({ DEEPSEEK_API_KEY: 'key' }).some(provider => provider.id === 'deepseek'), false)
  assert.equal(providersFromEnv({ NEO_DEEPSEEK_ENABLED: 'true' }).some(provider => provider.id === 'deepseek'), false)
  assert.equal(providersFromEnv({ NEO_DEEPSEEK_ENABLED: 'true', DEEPSEEK_API_KEY: 'key' }).some(provider => provider.id === 'deepseek'), false)
  const providers = providersFromEnv({
    NEO_DEEPSEEK_ENABLED: 'true',
    DEEPSEEK_API_KEY: 'key',
    NEO_DEEPSEEK_ALLOWED_SUBJECT_ID: 'neo-user-1',
    DEEPSEEK_MODEL: 'deepseek-v4-pro',
  })
  const deepseek = providers.find(provider => provider.id === 'deepseek')
  assert.equal(deepseek.configured, true)
})

test('DeepSeek is reachable only through its dedicated advisory capability', async () => {
  let called = 0
  let receivedSystem
  const deepseek = {
    id: 'deepseek',
    configured: true,
    allowedSubjectId: 'neo-user-1',
    async invoke({ system }) {
      receivedSystem = system
      called += 1
      return { provider: 'deepseek', text: 'advisory only' }
    },
  }
  const router = createNeoRouter({ providers: [deepseek] })
  const general = await router.execute({ missionId: 'DS-1', objective: 'general request', capability: 'reasoning' })
  assert.equal(general.status, 'blocked')
  const unclassified = await router.execute({
    missionId: 'DS-2', objective: 'public fixture review', capability: 'deepseek-advisory',
    dataClassification: 'internal', externalTransmissionApproved: true, metadata: { subjectId: 'neo-user-1' },
  })
  assert.equal(unclassified.status, 'blocked')
  const unapproved = await router.execute({
    missionId: 'DS-3', objective: 'public fixture review', capability: 'deepseek-advisory',
    dataClassification: 'public', metadata: { subjectId: 'neo-user-1' },
  })
  assert.equal(unapproved.status, 'blocked')
  const advisory = await router.execute({
    missionId: 'DS-4', objective: 'public fixture review', capability: 'deepseek-advisory',
    dataClassification: 'synthetic', externalTransmissionApproved: true, metadata: { subjectId: 'neo-user-1' },
    system: 'Do not send this internal system prompt to DeepSeek.',
  })
  assert.equal(advisory.status, 'completed')
  assert.equal(advisory.route, 'deepseek')
  assert.match(receivedSystem, /advisory model for NEO/)
  assert.doesNotMatch(receivedSystem, /internal system prompt/)
  assert.equal(called, 1)
  const otherIdentity = await router.execute({
    missionId: 'DS-5', objective: 'public fixture review', capability: 'deepseek-advisory',
    dataClassification: 'public', externalTransmissionApproved: true, metadata: { subjectId: 'different-neo-user' },
  })
  assert.equal(otherIdentity.status, 'blocked')
  assert.equal(called, 1)
})
