# Gate 054 — NEO Relay Implementation Blueprint

**Status:** engineering plan and review-intake package; not implementation acceptance  
**Canonical repository:** Shemsizedek/neo-system  
**Base:** main  
**Feature branch:** feature/neo-relay-gate054-implementation-blueprint  
**Related workstream:** https://github.com/Shemsizedek/neo-system/issues/1464  
**Source inspected:** apps/neo-telegram/server.mjs at blob SHA fa4b9eb225230642d07346732ab3a857fb2d2c83; apps/neo-telegram/package.json at blob SHA c57b475916c956b7425f46bdcd04980dc66ccb79.

## 1. Architecture decision: provider-independent Relay

The Relay is the logical service and protocol, not a Render service, Cloudflare Worker, database vendor, or single network endpoint.

- Canonical task state: PostgreSQL, accessed through a provider-neutral repository and transaction interface.
- Message confidentiality: retain the NTP 1.0 encrypted-envelope contract. Store encrypted envelope bytes and routing/operational metadata only.
- Compute: stateless HTTP relay instances may run on Render, another cloud, or self-managed infrastructure. Multiple instances share the same durable database and identity/policy configuration.
- Queue: PostgreSQL is the durable source of truth. An optional broker may accelerate wake-ups, but it must be rebuildable from PostgreSQL and must not own task state.
- Provider portability: use standard PostgreSQL, Node.js APIs, environment-based configuration, health/readiness checks, and documented backup/restore. Avoid provider-specific queues, proprietary database features, or platform-managed identity as protocol dependencies.
- Failure model: if the database is unavailable, fail closed for writes and claims. Never silently fall back to process memory or another provider's stale copy.
- Provider failover requires verified database restore/replication state, key/configuration validation, and explicit promotion. Two writable primaries are prohibited.

The existing Cloudflare NVSN home/status Worker is not the authenticated assignment backend. The inspected server.mjs is a reference message relay, not yet a durable task dispatcher.

## 2. Existing server map and endpoint allocation

Keep apps/neo-telegram/server.mjs as the HTTP composition layer initially, but split route handlers, authentication, services, and persistence into modules before task functionality grows further.

| Existing route | Current behavior | Planned durable behavior |
|---|---|---|
| GET /health | Static/reference relay status and founder enrollment state | Liveness only; add /ready for DB, migrations, key/config, and repository readiness. Health must distinguish prototype from accepted live mode. |
| POST /v0.5/relay/register | Verifies signed request and writes registration to process-local Map | Validate identity/key binding and capability policy; upsert registry and key history transactionally. Enrollment/privilege elevation remains separately authorized. |
| POST /v0.5/messages | Verifies signed request, NTP envelope, expiry; stores in process-local Map | Insert immutable encrypted envelope and delivery metadata in one DB transaction. Enforce unique message ID and idempotency key. |
| GET /v0.5/mailbox/{neo_id} | Scans in-memory messages and marks matches delivered | Query eligible recipient messages using indexed status/expiry; lease or mark delivery in a transaction; return ciphertext envelope only. |
| POST /v0.5/messages/{message_id}/ack | Adds ACK to in-memory record and marks message acknowledged | Append signed ACK receipt and update delivery state atomically; enforce recipient identity and idempotent receipt semantics. |

Add task routes without changing the message protocol:

| New route | Handler/service | Contract |
|---|---|---|
| POST /v0.5/tasks | TaskController.create → TaskService.submit | Validate sender, recipients, capability, TTL, approval state, encrypted payload reference/hash; create task, initial dispatch message, and audit receipt atomically. |
| GET /v0.5/tasks/{task_id} | TaskController.get | Return authorized task metadata and state; never decrypt or expose protected payloads. |
| GET /v0.5/tasks/inbox | TaskController.inbox | List tasks eligible for authenticated agent capability and recipient scope. |
| POST /v0.5/tasks/{task_id}/claim | TaskService.claim | Atomic single-worker claim with lease and claim receipt. Same-worker retry is idempotent. |
| POST /v0.5/tasks/{task_id}/heartbeat | TaskService.heartbeat | Extend only the current unexpired lease holder's lease, within configured maximum bounds. |
| POST /v0.5/tasks/{task_id}/progress | TaskService.appendProgress | Append-only signed progress receipt, sequence-checked and idempotent. |
| POST /v0.5/tasks/{task_id}/result | TaskService.submitResult | Store result metadata and encrypted result envelope/reference; transition to RESULT_SUBMITTED. |
| POST /v0.5/tasks/{task_id}/verify | TaskService.verifyResult | Authorized verifier records acceptance/rejection and evidence reference. Worker cannot self-verify unless policy explicitly permits. |
| POST /v0.5/tasks/{task_id}/close | TaskService.close | Close only a verified task; append closure receipt. |
| POST /v0.5/tasks/{task_id}/cancel | TaskService.cancel | Authorized cancellation; preserve claims and receipts. |

All routes use one middleware chain: bounded body parsing → signed request verification → timestamp/nonce replay protection → registered identity/key check → capability authorization → route handler → structured audit receipt. Preserve ECDSA P-256/SHA-256 request signatures and NTP 1.0 ciphertext-envelope checks. Bind each request signature to method, canonical path, timestamp, nonce, and body hash. Never accept plaintext task payloads as a shortcut.

## 3. PostgreSQL migration plan

Use ordered, reversible migrations under apps/neo-telegram/migrations/ (or the repository's established migration convention if discovered before implementation). The migration runner records version/checksum and refuses checksum drift.

### Migration 001 — identity registry

relay_agent_registry:
- neo_id TEXT PRIMARY KEY
- status TEXT NOT NULL CHECK status in PENDING, ACTIVE, SUSPENDED, REVOKED
- signing_public_key TEXT NOT NULL; encryption_public_key TEXT nullable; encryption_fingerprint TEXT nullable
- capabilities JSONB NOT NULL DEFAULT empty array, validated against a controlled capability vocabulary in application code
- registered_at TIMESTAMPTZ NOT NULL; updated_at TIMESTAMPTZ NOT NULL
- No private keys, seed phrases, or secret material.

For key rotation, add relay_agent_keys with key fingerprint, public key, validity window, status, and revocation metadata; do not overwrite history.

### Migration 002 — messages and delivery

relay_messages:
- message_id TEXT PRIMARY KEY; task_id UUID nullable; sender_neo_id and recipient_neo_id reference relay_agent_registry
- protocol TEXT constrained to NTP; protocol_version TEXT
- envelope_ciphertext BYTEA NOT NULL, or protected object reference plus verified hash if envelope size policy requires it
- payload_hash TEXT NOT NULL; created_at and expires_at TIMESTAMPTZ NOT NULL
- delivery_status TEXT NOT NULL; delivered_at and acknowledged_at nullable
- idempotency_key TEXT nullable; unique partial index on sender_neo_id + idempotency_key when non-null
- Indexes: recipient_neo_id + delivery_status + expires_at + created_at; expires_at; task_id.

### Migration 003 — tasks and attempts

relay_tasks:
- task_id UUID PRIMARY KEY; sender_neo_id references relay_agent_registry
- title TEXT; assignment_type TEXT; recipient_neo_ids TEXT[]; capability_scope TEXT[]
- priority SMALLINT; state TEXT
- created_at, not_before, due_at nullable, expires_at as TIMESTAMPTZ
- payload_ref TEXT; payload_hash TEXT; approval_state TEXT
- idempotency_key TEXT; request_hash TEXT; attempt_count INTEGER DEFAULT 0; max_attempts INTEGER
- Unique sender_neo_id + idempotency_key; index state + not_before + priority DESC + created_at; GIN indexes on recipient/capability arrays; index expires_at.
- relay_task_attempts: attempt UUID, task FK, worker identity, attempt number, started/ended timestamps, outcome, failure code; unique task_id + attempt_number.

### Migration 004 — claims, leases, receipts, dead letters

relay_task_claims:
- claim UUID primary key, task FK, worker identity FK, lease token hash, claimed_at, lease_expires_at, released_at, outcome.
- Partial unique index on task_id where released_at IS NULL to enforce one active claim per task. Lease token itself is never stored; store a cryptographic hash.
- Index lease_expires_at for recovery.

relay_task_receipts:
- receipt UUID primary key, task FK, optional message FK, actor identity FK, receipt_type, sequence_no, created_at, body_hash, optional encrypted_receipt_ref and signature metadata.
- Unique task_id + actor_neo_id + receipt_type + sequence_no, plus unique client receipt/idempotency identifier.
- Append-only at application and DB permission levels; normal runtime role receives no UPDATE/DELETE grants.

relay_dead_letters:
- dead-letter UUID primary key, task FK, reason code, failed_at, retry_count, recovery_state, reviewed_by, reviewed_at, recovery_note.
- No sensitive payload copy; refer to encrypted source envelope.

### Migration 005 — replay/idempotency persistence

relay_request_nonces:
- identity FK, nonce, expires_at, request_hash, created_at; unique identity + nonce.
- Index expires_at; cleanup deletes only expired nonce rows after the replay acceptance window.
- Rate limiting may use a shared cache or DB-backed counters; process-local rate buckets are not authoritative in a multi-instance deployment.

Migration safety: run migrations as a dedicated deployment step with a lock; application startup must not race schema migration. Use expand/contract migrations, backup and restore rehearsal, and rollback plans. No migration is applied in this gate.

## 4. Repository and service interfaces

Use TypeScript interfaces or documented JSDoc contracts; keep SQL out of controllers and route files.

- RelayUnitOfWork.run(work): executes a callback with a transaction and repository set; commits on success, rolls back on error.
- AgentRepository: getById, registerOrUpdate, getActiveKey, revokeKey, listCapabilities.
- MessageRepository: insert, getById, listInbox, markDelivered, appendAck.
- TaskRepository: insert, get, listEligible, transition(expectedState, nextState), listExpiredLeases.
- ClaimRepository: claimAtomically, heartbeat, releaseExpired.
- ReceiptRepository: append, listForTask; receipts are append-only.
- AttemptRepository: start, finish, listForTask.
- DeadLetterRepository: insert, list, recordDisposition.
- NonceRepository: consumeOnce(identity, nonce, expiry, requestHash), cleanupExpired.

Concrete implementation: PostgresUnitOfWork and Postgres*Repository. Test implementation: deterministic in-memory repositories for unit tests, plus real PostgreSQL integration tests for locking/constraints. The in-memory implementation must never be selectable in production mode.

Suggested module split:
- server.mjs: HTTP server, route registration, graceful shutdown only.
- src/http/authentication: signature, nonce, identity and key validation.
- src/http/routes/messages and src/http/routes/tasks.
- src/services/message-service and src/services/task-service.
- src/persistence/postgres: pool, unit of work, repositories, migrations.
- src/policy/capabilities and src/observability.

## 5. Transaction boundaries and concurrency rules

1. Task submission: one transaction inserts task, first outbound message, initial attempt if applicable, and SUBMITTED/QUEUED receipt. Commit all or none. Duplicate idempotency key + same request hash returns original task; same key + different hash returns 409.
2. Message submission: one transaction validates registered sender/recipient and inserts immutable message. Unique message ID and sender/idempotency constraint prevent duplicate storage.
3. Mailbox delivery: select recipient-eligible messages in a short transaction using row locks such as FOR UPDATE SKIP LOCKED; mark delivery/lease, then return results. Do not hold DB locks while a client processes messages.
4. ACK: one transaction verifies destination identity, inserts idempotent ACK receipt, and updates message delivery state. Duplicate identical ACK returns original receipt.
5. Task claim: one transaction locks task row, checks state, recipient, capability, not-before/expiry, attempt limit, and current active lease; inserts claim + attempt + CLAIMED receipt and transitions task to CLAIMED. Partial unique active-claim index is the final concurrency guard. Concurrent claimers: exactly one succeeds.
6. Heartbeat: one transaction updates lease expiry only where task, claim, worker identity, and lease-token hash match and current lease has not expired. Reject stale or superseded lease holders.
7. Progress: append signed, sequence-numbered receipt in a transaction; enforce idempotency and monotonic sequence per actor/task.
8. Result: one transaction inserts result receipt/reference, closes active claim, and moves task to RESULT_SUBMITTED. Result bytes remain encrypted; validate hash and authorized submitter.
9. Verification/close: verifier authorization and result status check; append verification receipt and transition to VERIFIED. Close is a separate transaction requiring VERIFIED and appends CLOSED receipt.
10. Cancel/reject/dead-letter: transition plus receipt and claim release (if policy permits) in one transaction. Never erase history.

Use READ COMMITTED with explicit row locks and unique constraints for normal operations; use SERIALIZABLE only where a proven invariant cannot be expressed through locks/constraints. Keep transactions short. Never perform network calls, signature-provider calls, or external work while holding a DB transaction open.

## 6. Lease expiry and recovery algorithm

- Claim creates a random high-entropy lease token returned once to the worker; persist only its hash. Lease has bounded duration and maximum total runtime.
- Worker heartbeats at approximately one-third of the lease duration. A heartbeat is valid only for the active claim and before lease expiry.
- Recovery worker polls claims where released_at IS NULL and lease_expires_at <= now(), ordered by expiry, using FOR UPDATE SKIP LOCKED.
- For each expired claim, in one transaction: re-check lease; mark claim expired/released; append LEASE_EXPIRED receipt; close attempt as timed out; increment attempt count; then either schedule retry with bounded exponential backoff plus jitter, mark BLOCKED pending policy/operator action, or move to dead letter after max attempts/expiry.
- Retry scheduling updates not_before and state to QUEUED; task retains its task ID and receipt history. A new claim gets a new claim ID and attempt number.
- If the old worker later reports, reject its stale lease token. A duplicate report with the same idempotency key returns the prior receipt only if the original operation was accepted.
- Recovery is safe across restarts because decisions derive from PostgreSQL. Multiple recovery instances may run because row locks and conditional updates serialize work.
- Dead-letter replay is an explicit authorized operation with a recorded disposition; never auto-replay indefinitely.
- If DB connectivity is lost, workers stop claiming and stop acknowledging task effects. Do not claim exactly-once transport: delivery is at-least-once; task effects are idempotent through durable IDs and constraints.

## 7. Two-agent automated test fixture

Create deterministic test-only identities agent-alpha and agent-beta with ephemeral ECDSA P-256 signing keypairs and separate encryption keypairs. Private keys exist only in test memory/fixtures and are never committed. Use test-only NTP 1.0 ciphertext envelopes with fixed fixture payloads, known hashes, short TTLs, and deterministic clocks.

- Alpha: authorized dispatcher; can submit assignments to Beta for a test capability such as relay.test.echo.
- Beta: enrolled worker; can read its inbox, claim, heartbeat, submit progress/result.
- Test verifier: separate role or explicit Alpha verification capability; Beta cannot verify its own result by default.
- PostgreSQL integration suite uses an isolated ephemeral test database/schema and two independent DB connections to prove locking. No production data or keys.

Required suites:

**Protocol/authentication**
- Valid signed request and encrypted NTP envelope accepted.
- Bad signature, wrong key binding, plaintext payload, oversized body, expired envelope rejected.
- Stale timestamp, duplicate nonce, revoked identity, wrong recipient and insufficient capability rejected.
- Path/method/body tampering invalidates request signature.

**Task lifecycle**
- Alpha submits; Beta sees task; Beta claims; ACK is distinct from claim; progress sequence increments; Beta submits result; verifier approves; task closes with complete receipt chain.
- Same idempotency key + same request returns same task; same key + changed body returns 409.
- Duplicate progress/result/ACK produces no duplicate effect.

**Concurrency and recovery**
- Two simultaneous claim attempts produce one active lease.
- Concurrent lease-recovery workers process a timed-out claim once.
- Heartbeat from stale token, old worker result after lease expiry, and duplicate claim are rejected or idempotently resolved.
- Restart API and recovery processes mid-claim; recover state from PostgreSQL.
- Worker offline past lease expiry; task is requeued with incremented attempt and bounded backoff.
- Max attempts/TTL moves task to dead letter.

**Integrity and operations**
- Tampered ciphertext/hash, altered receipt sequence, duplicate message ID, and nonce replay rejected.
- Database outage fails closed; no process-memory fallback.
- Migration from empty DB and previous schema; migration checksum drift rejected; backup/restore preserves tasks, leases, receipts, and nonce safety.
- Multiple API processes share task state and replay protections.
- Provider portability smoke test runs the same application against standard PostgreSQL outside the primary host.

Acceptance requires passing unit, HTTP integration, PostgreSQL concurrency, restart/recovery, security, and restore tests. A green syntax check or HTTP 200 is not acceptance evidence.

## 8. Relay review intake and integration controls

This branch contains the blueprint only. It is not an implementation branch and is not merged to main.

Review packet:
- Task: NEO-RELAY-G054-IMPLEMENTATION-BLUEPRINT
- Parent workstream: GitHub issue #1464
- Artifact: this file on feature/neo-relay-gate054-implementation-blueprint
- Requested review: NEO AI Relay / NEO Guard / NEOsync ORIGIN architecture and security review
- Required outcomes: approve, request changes, or reject; include reviewer identity, timestamp, artifact commit/hash, findings, and disposition.
- Integration rule: implementation work begins only after a Relay review receipt is recorded and the authorized human gate approves implementation scope.
- No direct commits to main; implementation changes require a separate feature branch, tests, review evidence, and pull request.
- No live dispatch, database provisioning, deployment, DNS change, key/secret change, or production permission change is authorized by this blueprint.

Important operational status: current NVSN runtime is a prototype and has no verified live assignment-dispatch endpoint. The GitHub branch and review packet can be prepared here, but actual signed Relay intake/acknowledgment cannot be represented as complete until a live authenticated Relay intake endpoint is verified and returns a durable receipt. This GitHub comment or branch is not a substitute for NEO AI Relay transport.

## 9. Delivery sequence

1. Relay reviews and accepts this blueprint.
2. Inspect repository conventions and add migration runner, config validation, PostgreSQL adapter, and schema migrations on a dedicated implementation branch.
3. Refactor current server routes onto service/repository interfaces without changing existing NTP contract behavior.
4. Implement durable messages and request-nonce persistence.
5. Implement task lifecycle and atomic leases.
6. Add recovery worker, dead-letter handling, observability, and readiness checks.
7. Pass two-agent integration/concurrency/restart/security/restore suites.
8. Deploy only to a separately approved staging target; prove two-node behavior and provider portability/restore.
9. Obtain explicit approval before any production integration or live dispatch.

**Gate 054 disposition:** blueprint prepared; feature branch established; Relay review packet staged. Relay transport receipt, implementation, staging acceptance, and production readiness remain unverified/not complete.

## Gate 056 — Review Resolution and Dispatch Semantics

**Review status checked:** 2026-12-03. The existing Gate 054 review request was rechecked against all comments on parent issue #1464. No independent review disposition from NEO AI Relay, NEO Guard, or NEOsync ORIGIN was present in the retrieved issue history. A GitHub comment by the project owner is not an independent agent review, and no signed Relay intake/ACK receipt is available. Review remains pending.

### Decision A — assignment cardinality (proposal; not approved)

**Recommended initial implementation: exclusive assignment.** One task represents one unit of work. Its recipient list is an eligibility set, not a fan-out instruction. Exactly one eligible worker may hold the active task lease at a time. The first valid atomic claim wins; competing claims receive a conflict/lease-held response. The task is not independently completed once per recipient.

If independent per-recipient execution is later required, implement it as a parent task plus one durable child assignment per recipient. Each child must have its own message delivery, claim, lease, attempt history, result, verification and closure. Do not emulate fan-out with one task row and one shared lease.

This is a proposed default for the first implementation. It is not a user-approved change to assignment semantics. Obtain explicit human confirmation before coding the task API or migrations.

### Decision B — mailbox delivery retry semantics (design resolution)

Inbox retrieval must use a bounded visibility lease, not a one-way DELIVERED transition:

1. In a transaction, select an eligible unacknowledged message and create or renew a delivery-attempt record with a unique attempt ID, recipient binding, visibility deadline, and attempt count.
2. Return the envelope and attempt metadata. The message remains unacknowledged; retrieval alone is not proof of receipt or task claim.
3. The recipient submits a signed ACK bound to the message ID and delivery attempt. Persist the ACK idempotently and append a receipt.
4. If the visibility lease expires without ACK, make the message eligible for redelivery under bounded retry/backoff. Preserve prior attempts and receipts.
5. Duplicate retrievals/ACKs must not create duplicate task effects. A stale attempt ACK must not overwrite a newer attempt or alter task claim state.
6. Exhausted attempts, expired message TTL, revoked recipient, or integrity failure route to an explicit dead-letter/quarantine disposition; never silently discard.
7. If durable storage is unavailable, fail closed. No in-memory fallback may acknowledge or advance delivery state.

Message ACK remains separate from task claim, execution, result submission, verification and closure.

### Portability and availability guardrails reaffirmed

Use portable PostgreSQL migrations and repository interfaces. Keep the database as the single durable authority for task state, leases, nonces, idempotency and receipts. Stateless relay compute may be replaced or run on different providers. Encrypted backups and a tested restore path are required before claiming recoverability. No second writable primary; promotion requires verified restore/replication and explicit authorization. An optional broker may accelerate delivery but is never the system of record.

### Gate 056 disposition and exit criteria

**Disposition: DESIGN CLARIFICATIONS RECORDED; REVIEW AND IMPLEMENTATION AUTHORIZATION STILL PENDING.**

Before implementation:
- NEO AI Relay, NEO Guard and NEOsync ORIGIN must each return an independent approve / request-changes / reject disposition tied to the exact reviewed artifact commit and content hash.
- The human owner must explicitly approve exclusive assignment as the initial task semantic, or specify the alternative.
- The human owner must authorize the implementation scope and a named staging target.
- A separate implementation branch and executable test plan must be established before code changes.

No application code, migrations, database, service, deployment, DNS, credentials, permissions, production settings or live dispatch were changed by Gate 056. The Gate 054 blueprint remains a design artifact, not an implementation or operational Relay receipt.
## Gate 057 — Authorization Checkpoint

**Checkpoint date:** 2026-12-03.

### Evidence check
- Re-fetched the current Gate 054/056 blueprint from the existing feature branch and verified content SHA `96f7c237cbb423613c195bfd44d28470d0eddf2e` before this checkpoint.
- Re-fetched all comments on parent issue #1464. The retrieved history contains the project-owner review requests and gate records, but no independent review disposition from NEO AI Relay, NEO Guard or NEOsync ORIGIN.
- No signed Relay delivery receipt or recipient ACK is evidenced in the retrieved record.
- No explicit human authorization for implementation scope, assignment cardinality or a named staging target is present in the current instruction.

### Authorization decision
**Disposition: HOLD — IMPLEMENTATION NOT AUTHORIZED.** A request to proceed to the next gate is not, by itself, approval to change assignment semantics, create or modify infrastructure, provision a database, deploy services, or begin implementation.

### Authorization required to open Gate 058
1. Confirm the proposed **exclusive assignment** model for the initial implementation, or explicitly specify parent/child fan-out semantics.
2. Approve the implementation scope: durable message persistence and database-backed nonce/idempotency first, followed by task claims/leases and the recovery worker, subject to the blueprint's test gates.
3. Identify the exact staging target and authorize its use. No paid resource or provider change is implied.
4. Obtain independent Relay, Guard and ORIGIN review dispositions tied to the exact blueprint commit and content hash. If those agents cannot reach a live authenticated Relay endpoint, record the review as unavailable; do not fabricate ACKs or treat this GitHub record as Relay transport.

### Safety boundary
No source implementation, migration, database provisioning, service configuration, deployment, DNS, secrets, permissions, production setting or live dispatch was changed by Gate 057. The existing feature branch remains a blueprint/review branch and must not be repurposed as the implementation branch.

## Gate 058 — Authorization & Review Intake

**Checkpoint date:** 2026-12-03.  
**Disposition: HOLD — ENTRY CONDITIONS NOT MET; IMPLEMENTATION NOT AUTHORIZED.**

### Fresh evidence check
- Re-fetched parent issue #1464 and its complete comment history. The issue remains open. The latest gate-specific entry remains the project-owner-authored Gate 057 checkpoint; no newer independent reviewer disposition was present.
- Re-fetched this blueprint from `feature/neo-relay-gate054-implementation-blueprint`. Current blob/content SHA at checkpoint entry: `18fa7eee6fd25c602faa5d45e7b29dd96060777f`.
- The available issue history still contains no independent approve / request-changes / reject disposition from NEO AI Relay, NEO Guard, or NEOsync ORIGIN tied to the exact blueprint artifact.
- No signed Relay intake receipt, delivery receipt, or recipient ACK was evidenced. GitHub issue comments remain a review record, not authenticated NEO AI Relay transport.
- The latest user instruction was to proceed to the next gate; it did not explicitly resolve assignment cardinality, authorize implementation scope, or name a staging target.

### Entry conditions still outstanding
1. **Assignment cardinality:** explicit human confirmation of exclusive assignment for the initial implementation, or an explicit parent-task/child-assignment fan-out design.
2. **Implementation scope:** explicit authorization for durable message persistence and database-backed nonce/idempotency first, followed by task claims/leases and recovery, subject to the specified test gates.
3. **Staging target:** exact service/project/environment and authorization to use it. No paid resource, new provider, or resource commitment is implied.
4. **Independent review:** separate Relay, Guard, and ORIGIN review dispositions, each identifying reviewer identity, timestamp, exact artifact commit/hash, findings, and approve / request-changes / reject outcome. If live authenticated Relay intake is unavailable, record it as unavailable rather than manufacturing a receipt.

### Gate decision
The Gate 058 evidence check is complete, but the gate cannot advance to implementation. Preserve the existing blueprint branch as review-only. Do not create migrations, alter application code, provision or repurpose databases, configure services, deploy, change DNS/secrets/permissions, or initiate live dispatch.

**Next eligible action:** obtain the explicit human decisions in items 1–3 and independent review evidence in item 4. Then revalidate the exact artifact and open a separately named implementation branch only after authorization.
