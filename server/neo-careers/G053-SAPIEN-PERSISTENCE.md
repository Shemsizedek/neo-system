# NEO-G053 — Sapien persistence and dispatch review

## Design

This is a synthetic-only, unmerged review implementation stacked on G052.
The existing G049 catalogue is an in-memory snapshot; do not use it for
live or expiring work. G053 reads through a PostgreSQL function on every
discovery call. Cancelled and expired orders are excluded, including by ID.

- Budget and work-order rows carry composite tenant keys, fixed integer cents,
  independent review and unique backlog/evidence identifiers.
- Review locks the order and its budget row before checking capacity, then
  changes reservation, state and audit event in one transaction. Cancellation
  returns capacity once; expire/cancel prevents new proposals. Expiry hides
  listings; an explicit cancellation releases capacity.
- Assignment, completion and dispatch records are synthetic review proposals.
  They do not establish consent, verified completion, a funded job, actual
  dispatch or a payment entitlement. Evidence references are opaque fixtures.
  Real proof validation remains a precondition to any future live implementation.
- No copied G049 opportunity records; no public search. The G050 local JSON-RPC
  discovery handler now supports a verified-principal-scoped async registry.
- Every call binds the authenticated tenant and subject into a parameterized SQL
  query; the SQL function compares both against a database-login mapping.
  No tenant, subject, role, or connection selector is supplied by the RPC client.

## Database identity / provisioning boundary

Migration 003 requires an isolated, dedicated NOLOGIN, NOSUPERUSER,
NOBYPASSRLS owner with no role/database creation authority. It creates no roles,
no public execution grants and no connection. RLS is forced on all new tables;
policies use session_user, not mutable session variables. Functions have fixed
search paths and fully qualified relation names. The actor lookup requires an
active, separately provisioned synthetic login mapping and scope.

A trusted administrator must provision verified login-to-principal mappings and
explicitly grant only the required entry-point execution after independent
review. The service must not expose SQL or database credentials to callers,
share a privileged login across principals, allow role impersonation, grant
table DML, grant the internal helpers or use an owner/superuser/bypass role as
a runtime login. Verify database/schema ownership, default ACLs, indirect
membership, connection pool isolation, role revocation and fresh read committed
transactions before granting any access. Do not infer NEOPass membership from
a client-provided token field. The real verifier and login connector remain
unimplemented; the application adapter takes trusted injected functions.

RLS is defense in depth, not proof of real authentication. PostgreSQL policies
and locks: https://www.postgresql.org/docs/current/sql-createpolicy.html ;
https://www.postgresql.org/docs/current/explicit-locking.html .

## Validation

Executed on Node 24, using the source from G052's exact head and the G053
changes:
```sh
node --test server/neo-careers/sapien-workforce-preview.test.mjs server/neo-careers/g050-discovery.test.mjs server/neo-careers/sapien-work-orders.test.mjs server/neo-careers/sapien-persistent-discovery.test.mjs
```
15 passed, 0 failed. The five G053 cases use an injected mock of the SQL
connector; they prove application wiring, not database RLS or transactions.

The SQL acceptance script requires an independently provisioned, isolated
throwaway PostgreSQL 15+ cluster and an empty database named neo_g053_test.
It creates disposable roles, exercises isolation under different session users,
role revocation, scope checks, review independence, budget exhaustion, projection
expiry/cancellation, consent and completion proposal constraints; it is not a
production migration runner.
```sh
psql -X -v ON_ERROR_STOP=1 -d neo_g053_test -f server/neo-careers/tests/g053_disposable_acceptance.sql
```
Do not run against a live or shared cluster. PostgreSQL was unavailable in the
local execution environment, so this SQL suite and concurrent review races are
NOT yet executed. Test simultaneous approvals on separate connections and
assert the committed total never exceeds the ceiling; verify RLS, SQL syntax,
ACLs and transaction semantics before any staging activation.

No provider calls, employer verification, real identity linkage, actual
jobs, dispatch, funding, payroll, token release, database migration, publication
or production deployment. G049/G050/G052 remain unmerged dependencies.
