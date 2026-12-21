# NEO-G052 — Sapien Work Order Engine (review only)

NEO Sapien Network supplies work; NEO Careers provides discovery. NEOsync can
prepare proposed backlog items, but the project sponsor and independent reviewers
control the transition to a review-ready work order.

## Offline lifecycle

1. A budget reviewer records a **synthetic** project ceiling with evidence and expiry.
2. A project author submits a scoped backlog item and fixed USD estimate (integer cents).
3. An independent order reviewer checks the order and budget evidence. Neither the
   author nor the budget reviewer may approve the order. The review reserves
   simulated capacity, not cash or tokens.
4. A tenant-authorized Careers preview operator can convert a review-ready active
   order to a G049 synthetic fixture. G049 independently requires employer review.
5. A human principal may make a non-authorizing assignment proposal after consent
   is evidenced. For AI services, verify the legal/human principal's authorization.
   AI services are remote contracts, not employees; no autonomous contracting.
6. An independent cancellation returns simulated budget capacity. Expired orders
   are excluded from this engine's discovery/export; cancellation must release
   their simulated capacity explicitly.

Example programs: NEO Houses, NEO Holy Stewards, NEO Developments, and
NEO node operations. Houston is the initial example location; tenant identifiers
and work location are separately scoped. No real employment opportunity is asserted.

## Integration and release boundary

- Existing G049 and G050 remain stacked, unmerged dependencies.
- Authentication and evidence are synchronous trusted-host injection boundaries;
  no NEOPass integration, actual authorization or identity verification is installed.
- G049 imports immutable synthetic snapshots; it does not propagate expiry or
  cancellation from G052. Do not export snapshots to any public/live catalogue.
  Live release requires a persistence-backed, expiring, revocable listing projection.
- Review receipts are hashes of records and metadata, not signatures, not
  tamper-evident durable logs and not signed Relay receipts.
- State is process-local, no production database connection, concurrency across
  processes, live provider requests, applications, hiring, settlement or payment.
- No live work should be offered until approved funding, labor classification,
  employment terms, worker safeguards and lawful payment arrangements are verified.

## Focused regression command

```sh
node --test server/neo-careers/sapien-workforce-preview.test.mjs server/neo-careers/g050-discovery.test.mjs server/neo-careers/sapien-work-orders.test.mjs
```

Next: PostgreSQL transaction and tenant isolation design, authenticated principal
verification, durable audit/consent records, expiry/cancellation propagation and
independent review of the existing stacked PRs before private activation.
