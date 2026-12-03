const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 90;

function encode(value) {
  return encodeURIComponent(String(value));
}

export function createRedisRunStore({
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
  prefix = 'neo:parent-agent-scheduler:runs',
  ttlSeconds = DEFAULT_TTL_SECONDS,
  leaseSeconds = 20 * 60,
  now = () => new Date(),
  fetchImpl = fetch,
} = {}) {
  if (!url || !token) throw new Error('durable scheduler run store requires Upstash Redis REST credentials');
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 86400 || ttlSeconds > 31536000) {
    throw new Error('scheduler receipt TTL must be between one day and one year');
  }
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 3600) {
    throw new Error('scheduler run lease must be between 30 seconds and one hour');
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
      const current = now();
      const nowMs = current instanceof Date ? current.getTime() : Date.parse(current);
      if (!Number.isFinite(nowMs)) throw new Error('scheduler clock is invalid');
      const receipt = {
        key,
        ...structuredClone(metadata),
        status: 'running',
        claimedAt: new Date(nowMs).toISOString(),
        leaseExpiresAtMs: nowMs + leaseSeconds * 1000,
      };
      const script = "local current=redis.call('GET',KEYS[1]); if current then local ok,receipt=pcall(cjson.decode,current); if not ok then return -1 end; if receipt.status~='running' then return 0 end; if tonumber(receipt.leaseExpiresAtMs or 0)>tonumber(ARGV[3]) then return 0 end end; redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2]); return 1";
      const result = await command(['EVAL', script, 1, keyFor(key), JSON.stringify(receipt), ttlSeconds, nowMs]);
      if (result === -1) throw new Error('scheduler receipt is corrupt');
      return result === 1 || result === '1';
    },
    async finish(key, status, details = {}) {
      if (!['completed', 'failed'].includes(status)) throw new Error('invalid scheduler receipt status');
      const current = now();
      const nowMs = current instanceof Date ? current.getTime() : Date.parse(current);
      if (!Number.isFinite(nowMs)) throw new Error('scheduler clock is invalid');
      const script = "local current=redis.call('GET',KEYS[1]); if not current then return 0 end; local ok,receipt=pcall(cjson.decode,current); if not ok then return -1 end; if receipt.status~='running' then return 0 end; local okDetails,details=pcall(cjson.decode,ARGV[1]); if not okDetails then return -1 end; for k,v in pairs(details) do receipt[k]=v end; receipt.status=ARGV[2]; receipt.finishedAt=ARGV[3]; redis.call('SET',KEYS[1],cjson.encode(receipt),'EX',ARGV[4]); return 1";
      const result = await command(['EVAL', script, 1, keyFor(key), JSON.stringify(structuredClone(details)), status, new Date(nowMs).toISOString(), ttlSeconds]);
      if (result === -1) throw new Error('scheduler receipt is corrupt');
      if (result !== 1 && result !== '1') throw new Error('cannot finish an unclaimed scheduler run or an already terminal scheduler run');
      return this.get(key);
    },
    async get(key) {
      const current = await command(['get', keyFor(key)]);
      if (!current) return null;
      try { return JSON.parse(current); } catch { throw new Error('scheduler receipt is corrupt'); }
    },
  });
}
