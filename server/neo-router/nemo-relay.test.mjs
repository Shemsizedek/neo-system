import test from 'node:test'
import assert from 'node:assert/strict'
import { createNemoRelayRunner } from './nemo-relay.mjs'

test('runs normally without loading NeMo Relay when disabled', async () => {
  let loaded = false
  const run = createNemoRelayRunner({ loadRelay: async () => { loaded = true; return {} } })
  const result = await run('neo-test', async () => 'ok')
  assert.equal(result, 'ok')
  assert.equal(loaded, false)
})

test('wraps an operation in a NeMo Relay agent scope when enabled', async () => {
  const calls = []
  const run = createNemoRelayRunner({
    enabled: true,
    loadRelay: async () => ({
      ScopeType: { Agent: 'agent' },
      withScope: async (name, type, callback) => {
        calls.push({ name, type })
        return callback()
      },
    }),
  })
  const result = await run('neo-ai-gateway.execute', async () => 'completed')
  assert.equal(result, 'completed')
  assert.deepEqual(calls, [{ name: 'neo-ai-gateway.execute', type: 'agent' }])
})

test('propagates Relay runtime failures rather than silently bypassing an enabled integration', async () => {
  const run = createNemoRelayRunner({ enabled: true, loadRelay: async () => ({}) })
  await assert.rejects(run('neo-test', async () => 'should-not-run'), /nemo_relay_runtime_api_unavailable/)
})
