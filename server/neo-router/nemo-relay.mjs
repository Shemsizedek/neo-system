const DEFAULT_SCOPE = 'neo-ai-gateway.execute'

export function createNemoRelayRunner({
  enabled = false,
  loadRelay = () => import('nemo-relay-node'),
} = {}) {
  let relayPromise

  return async function runWithNemoRelay(operation, callback) {
    if (typeof callback !== 'function') throw new TypeError('callback_required')
    if (!enabled) return callback()

    relayPromise ??= loadRelay()
    const relay = await relayPromise
    if (typeof relay.withScope !== 'function' || !relay.ScopeType?.Agent) {
      throw new Error('nemo_relay_runtime_api_unavailable')
    }

    return relay.withScope(operation || DEFAULT_SCOPE, relay.ScopeType.Agent, async () => callback())
  }
}
