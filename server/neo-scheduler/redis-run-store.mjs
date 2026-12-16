const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 90;

function encode(value) {
  return encodeURIComponent(String(value));
}

export function createRedisRunStore({
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
  prefix = 'neo:parent-agent-scheduler:runs',
  ttlSeconds = DEFAULT_TTL_SECONDS,
  fetchImpl = fetch,
} = {}) {
  if (!url || !token) throw new Error('durable scheduler run store requires Upstash Redis REST credentials');
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 86400 || ttlSeconds > 31536000) {
    throw new Error('scheduler receipt TTL must be between one day and one year');
  }
  const endpoint = url.replace(/\/$/, '');
  const keyFor = (key) => `${prefix}:${key}`;
  async function command(parts) {
    const response = await fetchImpl(`${endpoint}/${parts.map(encode).join('/')}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`scheduler Redis command failed: ${response.status}`);
    const payload = await response.json();
    if (payload?.error) throw new Error('scheduler Redis command rejected');
    return payload?.result;
  }
  return Object.freeze({
    mode: 'upstash-redis',
    durable: true,
    async claim(key, metadata) {
      const receipt = {
        key,
        ...structuredClone(metadata),
        status: 'running',
        claimedAt: new Date().toISOString(),
      };
      const result = await command(['set', keyFor(key), JSON.stringify(receipt), 'NX', 'EX', ttlSeconds]);
      return result === 'OK';
    },
    async finish(key, status, details = {}) {
      if (!['completed', 'failed'].includes(status)) throw new Error('invalid scheduler receipt status');
      const current = await command(['get', keyFor(key)]);
      if (!current) throw new Error('cannot finish an unclaimed scheduler run');
      let receipt;
      try { receipt = JSON.parse(current); } catch { throw new Error('scheduler receipt is corrupt'); }
      if (receipt.status !== 'running') throw new Error('scheduler receipt is already terminal');
      const next = {
        ...receipt,
        ...structuredClone(details),
        status,
        finishedAt: new Date().toISOString(),
      };
      await command(['set', keyFor(key), JSON.stringify(next), 'EX', ttlSeconds]);
      return structuredClone(next);
    },
    async get(key) {
      const current = await command(['get', keyFor(key)]);
      if (!current) return null;
      try { return JSON.parse(current); } catch { throw new Error('scheduler receipt is corrupt'); }
    },
  });
}
