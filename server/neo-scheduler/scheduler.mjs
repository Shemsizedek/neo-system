import crypto from 'node:crypto';

const PARENT_AGENTS = Object.freeze([
  'neo-social-media-agent',
  'neo-advocate-agent',
  'neosync-temple-agent',
  'neo-system-health-agent',
  'neo-market-agent',
]);
const STATUSES = new Set(['active', 'paused', 'disabled']);
const APPROVAL_CLASSES = new Set(['A', 'B', 'C', 'D']);
const KILL_SWITCH_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/;

function fail(message) {
  throw new Error(`scheduler registry invalid: ${message}`);
}

function parseField(source, min, max, fieldName) {
  const values = new Set();
  for (const item of source.split(',')) {
    if (!item) fail(`empty ${fieldName} field item`);
    const [rangePart, stepPart, extra] = item.split('/');
    if (extra !== undefined) fail(`invalid ${fieldName} step`);
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1 || step > max - min + 1) fail(`invalid ${fieldName} step`);
    let start;
    let end;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (/^\d+-\d+$/.test(rangePart)) {
      [start, end] = rangePart.split('-').map(Number);
    } else if (/^\d+$/.test(rangePart)) {
      start = Number(rangePart);
      end = stepPart === undefined ? start : max;
    } else {
      fail(`unsupported ${fieldName} expression: ${item}`);
    }
    if (start < min || end > max || start > end) fail(`out-of-range ${fieldName} expression: ${item}`);
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return { values, unrestricted: source === '*' };
}

export function parseCronExpression(expression) {
  if (typeof expression !== 'string') fail('cron expression must be a string');
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) fail('cron expression must have exactly five fields');
  return {
    minute: parseField(parts[0], 0, 59, 'minute'),
    hour: parseField(parts[1], 0, 23, 'hour'),
    dayOfMonth: parseField(parts[2], 1, 31, 'day-of-month'),
    month: parseField(parts[3], 1, 12, 'month'),
    dayOfWeek: parseField(parts[4], 0, 7, 'day-of-week'),
  };
}

function zonedParts(date, timeZone) {
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
      hourCycle: 'h23',
    });
  } catch {
    fail(`invalid IANA timezone: ${timeZone}`);
  }
  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const weekday = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 })[parts.weekday];
  return {
    minute: Number(parts.minute),
    hour: Number(parts.hour),
    dayOfMonth: Number(parts.day),
    month: Number(parts.month),
    dayOfWeek: weekday,
  };
}

export function cronMatches(expression, date, timeZone = 'UTC') {
  const cron = parseCronExpression(expression);
  const local = zonedParts(date, timeZone);
  const dayOfWeekValues = new Set([...cron.dayOfWeek.values].map((value) => value === 7 ? 0 : value));
  const domMatch = cron.dayOfMonth.values.has(local.dayOfMonth);
  const dowMatch = dayOfWeekValues.has(local.dayOfWeek);
  const calendarMatch = cron.dayOfMonth.unrestricted || cron.dayOfWeek.unrestricted
    ? domMatch && dowMatch
    : domMatch || dowMatch;
  return cron.minute.values.has(local.minute)
    && cron.hour.values.has(local.hour)
    && cron.month.values.has(local.month)
    && calendarMatch;
}

export function validateSchedulerRegistry(registry) {
  if (!registry || registry.schemaVersion !== 1) fail('schemaVersion must equal 1');
  if (!Array.isArray(registry.parentAgents)) fail('parentAgents must be an array');
  const parentIds = registry.parentAgents.map((parent) => parent?.id);
  if (parentIds.length !== PARENT_AGENTS.length || new Set(parentIds).size !== PARENT_AGENTS.length
    || PARENT_AGENTS.some((id) => !parentIds.includes(id))) {
    fail('registry must declare exactly the five canonical parent agents');
  }
  for (const parent of registry.parentAgents) {
    if (typeof parent.name !== 'string' || !parent.name.trim()) fail(`parent name missing: ${parent.id}`);
    if (parent.status !== 'active' && parent.status !== 'paused') fail(`invalid parent status: ${parent.id}`);
  }
  if (!Array.isArray(registry.lanes)) fail('lanes must be an array');
  const laneIds = new Set();
  for (const lane of registry.lanes) {
    if (!lane?.id || typeof lane.id !== 'string' || laneIds.has(lane.id)) fail('lane IDs must be unique non-empty strings');
    laneIds.add(lane.id);
    if (!parentIds.includes(lane.parentId)) fail(`unknown parent for lane ${lane.id}`);
    if (!STATUSES.has(lane.status)) fail(`invalid status for lane ${lane.id}`);
    if (!lane.purpose || !lane.handler || !lane.sourceOfTruth || !lane.auditDestination) fail(`incomplete lane contract: ${lane.id}`);
    if (!APPROVAL_CLASSES.has(lane.approvalClass)) fail(`invalid approval class: ${lane.id}`);
    if (!Array.isArray(lane.destinations)) fail(`destinations must be an array: ${lane.id}`);
    if (!KILL_SWITCH_PATTERN.test(lane.killSwitch || '')) fail(`invalid kill switch: ${lane.id}`);
    if (!lane.resourceLimits || !Number.isInteger(lane.resourceLimits.timeoutSeconds)
      || lane.resourceLimits.timeoutSeconds < 1 || lane.resourceLimits.timeoutSeconds > 900) {
      fail(`timeoutSeconds must be between 1 and 900: ${lane.id}`);
    }
    if (lane.cadence?.type !== 'cron' || typeof lane.cadence.expression !== 'string') {
      fail(`only five-field cron cadence is supported in v1: ${lane.id}`);
    }
    parseCronExpression(lane.cadence.expression);
    zonedParts(new Date(0), lane.timeZone);
  }
  return true;
}

export function dueLanes(registry, now = new Date()) {
  validateSchedulerRegistry(registry);
  const minute = new Date(now);
  if (!Number.isFinite(minute.getTime())) fail('invalid dispatcher time');
  minute.setUTCSeconds(0, 0);
  return registry.lanes.filter((lane) => {
    const parent = registry.parentAgents.find((item) => item.id === lane.parentId);
    return lane.status === 'active' && parent.status === 'active'
      && cronMatches(lane.cadence.expression, minute, lane.timeZone);
  });
}

export function createMemoryRunStore() {
  const receipts = new Map();
  return {
    async claim(key, metadata) {
      if (receipts.has(key)) return false;
      receipts.set(key, { key, ...structuredClone(metadata), status: 'running', claimedAt: new Date().toISOString() });
      return true;
    },
    async finish(key, status, details = {}) {
      const receipt = receipts.get(key);
      if (!receipt) throw new Error('cannot finish an unclaimed scheduler run');
      receipts.set(key, { ...receipt, ...structuredClone(details), status, finishedAt: new Date().toISOString() });
    },
    list() { return [...receipts.values()].map((item) => structuredClone(item)); },
  };
}

export async function dispatchDueLanes({
  registry,
  now = new Date(),
  handlers,
  runStore,
  authorize,
  audit,
  authorizationContext = async () => ({}),
  relayGate,
  requireRelayReceipt = false,
  requireDurableAudit = false,
  requireDurableRunStore = false,
  env = process.env,
}) {
  const due = dueLanes(registry, now);
  if (!handlers || !runStore || typeof runStore.claim !== 'function'
    || typeof runStore.finish !== 'function' || typeof authorize !== 'function'
    || !(typeof audit === 'function' || typeof audit?.append === 'function') || typeof authorizationContext !== 'function') {
    fail('handlers, durable runStore, authorization preflight, and audit callback are required');
  }
  if (requireDurableAudit && audit.durable !== true) fail('durable audit sink is required for production dispatch');
  if (requireDurableRunStore && runStore.durable !== true) fail('durable run store is required for production dispatch');
  if (requireRelayReceipt && typeof relayGate !== 'function') fail('verified Relay intake receipt required for production dispatch');
  const writeAudit = typeof audit === 'function' ? audit : event => audit.append(event);
  const minute = new Date(now);
  minute.setUTCSeconds(0, 0);
  const results = [];
  for (const lane of due) {
    const parent = registry.parentAgents.find((item) => item.id === lane.parentId);
    if (env[lane.killSwitch] !== 'true') {
      results.push({ laneId: lane.id, status: 'kill_switch_off' });
      continue;
    }
    const handler = handlers[lane.handler];
    if (typeof handler !== 'function') {
      results.push({ laneId: lane.id, status: 'handler_unavailable' });
      continue;
    }
    const runKey = `${lane.id}:${minute.toISOString()}`;
    const claimed = await runStore.claim(runKey, { laneId: lane.id, parentId: parent.id, scheduledFor: minute.toISOString() });
    if (!claimed) {
      results.push({ laneId: lane.id, status: 'duplicate_skipped', runKey });
      continue;
    }
    try {
      const context = await authorizationContext({ lane: structuredClone(lane), parent: structuredClone(parent), now: minute });
      const permission = await authorize({ ...context, lane: structuredClone(lane), parent: structuredClone(parent), now: minute });
      if (!permission?.allowed) throw new Error('authorization preflight denied');
      const relay = typeof relayGate === 'function'
        ? await relayGate({ ...context, lane: structuredClone(lane), parent: structuredClone(parent), authorization: permission })
        : null;
      if (requireRelayReceipt && relay?.accepted !== true) throw new Error('verified Relay intake receipt required');
      await writeAudit({ event: 'lane.started', laneId: lane.id, parentId: parent.id, runKey, outcome: 'authorized', relayReceiptId: relay?.receiptId });
      const controller = new AbortController();
      let timeout;
      let output;
      try {
        output = await Promise.race([
          Promise.resolve().then(() => handler({
            lane: structuredClone(lane),
            parent: structuredClone(parent),
            now: minute,
            signal: controller.signal,
            authorization: permission,
          })),
          new Promise((_, reject) => {
            timeout = setTimeout(() => {
              const error = new Error('lane execution timed out');
              error.name = 'AbortError';
              controller.abort(error);
              reject(error);
            }, lane.resourceLimits.timeoutSeconds * 1000);
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
      await runStore.finish(runKey, 'completed', { completedAt: new Date().toISOString() });
      await writeAudit({ event: 'lane.completed', laneId: lane.id, parentId: parent.id, runKey, outcome: 'completed' });
      results.push({ laneId: lane.id, status: 'completed', runKey, output });
    } catch (error) {
      await runStore.finish(runKey, 'failed', { errorCode: error?.name === 'AbortError' ? 'timeout' : 'execution_failed' });
      await writeAudit({ event: 'lane.failed', laneId: lane.id, parentId: parent.id, runKey, outcome: 'failed' });
      results.push({ laneId: lane.id, status: 'failed', runKey, error: error?.message || 'execution failed' });
    }
  }
  return results;
}

export const NEO_PARENT_AGENT_IDS = PARENT_AGENTS;
