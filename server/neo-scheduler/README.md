# NEO Custom-Cadence Scheduler — Gate 078

This package is the deterministic scheduling core for NEO parent-agent sub-lanes. It is deliberately not a production scheduler yet.

## Parent ownership

The registry must contain exactly these five parent identities:

- NEO Social Media Agent
- NEO Advocate Agent
- NEOsync Temple Agent
- NEO System Health Agent
- NEO Market Agent

A lane is always owned by one parent. A lane is not a sixth parent agent.

## Cadence contract (v1)

Each lane declares a five-field numeric cron expression and an IANA timezone. Supported field syntax is numeric values, comma lists, ranges, wildcard, and step forms. Month/day names, question-mark, L, W, and seconds are intentionally unsupported.

Evaluation uses local wall-clock time in the declared IANA timezone:

- Spring-forward: a nonexistent local time does not execute.
- Fall-back: a repeated local time matches twice, once for each UTC instant.
- The dispatcher run key includes the UTC minute, so those two repeated local-time occurrences remain distinct.
- GitHub Actions cron is only a wake-up signal; it is not an exact-time SLA. A production dispatcher must evaluate due work and record scheduled time, actual start, finish, and lateness.

Day-of-month and day-of-week follow traditional cron OR semantics when both are restricted.

## Dispatcher contract

dispatchDueLanes requires all of the following to be injected:

- handler map, with each handler receiving an AbortSignal;
- run store with atomic claim(key, metadata) and finish(key, status, details);
- authorization preflight that returns { allowed: true } only after validating parent/lane permissions and mission-specific approvals;
- audit callback writing a durable audit receipt;
- lane-specific environment kill switch set to the exact string true.

A production run store must make claim atomic across concurrent workers and persist receipts durably. The included createMemoryRunStore is test-only and is not suitable for production, multi-process operation, or restarts. A durable Upstash Redis adapter is provided in redis-run-store.mjs; it requires configured credentials, an operational Redis service, and explicit wiring. The adapter has not been connected to a live dispatcher.

Handlers must honor AbortSignal and must not start irreversible work before authorization and any required approval. The timeout race bounds the dispatcher wait; a handler that ignores AbortSignal could continue running after timeout. Therefore production handlers must be cancellation-aware and idempotent.

## Relay and approval boundary

Before any content/code work product is published, deployed, or integrated, its handler must route the work through the NEO AI Relay. If Relay intake, audit, authorization, or approval is unavailable, the handler must hold the work. This scheduler core does not itself implement the Relay adapter, identity resolver, durable audit sink, or approval service.

## Current activation state

- Registry contains the five parent identities and zero active lanes.
- No existing ChatGPT parent schedule has been changed.
- No dispatcher heartbeat is enabled.
- A durable Redis run-store adapter exists but is not configured or wired into a live dispatcher.
- No deployment or production activation is authorized by this implementation.

## Test

Run: node --test server/neo-scheduler/*.test.mjs

## Gate 080 staging acceptance boundary

The staging-harness.mjs fixture is deliberately synthetic. It registers exactly one no-op lane under one of the five canonical parent identities, writes only in-memory test receipts, and refuses construction unless stagingMode: true and externalSideEffects: false are explicit. It is not a production handler registry and must not be deployed as one.

The dispatcher supports a mandatory Relay preflight (requireRelayReceipt: true) and accepts either a durable audit callback or the append() interface returned by createRedisAuditSink. Production enforcement can require both audit.durable === true and runStore.durable === true.

The Redis run store now uses atomic Lua scripts for run claiming and terminal receipt transitions. Running claims carry a bounded lease; an expired lease can be reclaimed after process restart, while completed/failed receipts remain idempotently terminal. Corrupt receipts fail closed.

The Gate 080 GitHub Actions workflow runs only synthetic tests. A green CI result does not establish a live NEO Pass grant, live Redis persistence, or a real Relay receipt. The existing Render Key Value resource neo-crown-security-staging was found suspended with persistence disabled during the 2026-12-03 staging inventory. It is not a valid durable scheduler datastore.

**Activation remains prohibited** until a real NEO Pass scheduler grant and step-up verifier, durable staging Redis, authoritative Relay intake/receipt verifier, and isolated staging heartbeat test matrix are independently evidenced. No production lane, handler, heartbeat, or parent-agent schedule is activated by this code.
