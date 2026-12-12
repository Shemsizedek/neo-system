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