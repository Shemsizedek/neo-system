# G054-C — Disposable Careers database acceptance
December 28, 2026 · Internal engineering review only

**Result: the isolated database tests passed. No standing service was installed.**
Base: [G053 draft #1503](https://github.com/Shemsizedek/neo-system/pull/1503) at `40bf17f5fe9bdc0df3868bf017a75e5203a1379b`.
The runner pins four SQL fixtures and four discovery modules by SHA-256 after normalizing CRLF to LF.

## What was observed

| Check | Result |
| --- | --- |
| Scratch, PostgreSQL 16.2 | G053 original psql script and the final Node lab passed. |
| NEO Windows host, PostgreSQL 18.7 | The final Node lab passed using an existing portable runtime, not a service. No host psql required. |
| Database acceptance | The G053 script returned its expected success sentinel. Checks include tenant isolation, restricted grants, review independence, cancellation, expiry, revocation, proposal constraints and audit totals. |
| Competing reviews, holder commits | Two 6,000-cent orders competed for 10,000 synthetic cents. The second backend waited on the first, then failed for exhausted capacity. |
| Competing reviews, holder rolls back | The second backend waited and then succeeded. Each scenario ended with 6,000 reserved, a single review-ready order, one draft and one review event. |
| Restart | Both resulting states survived a controlled stop and start of the same throwaway cluster. Dispatch and payment authorization stayed false. |
| G050/G053 read path | In-process RPC used the actual SQL adapter. The test resolved one synthetic order, rejected a mismatched tenant, returned null after cancellation, then rejected a revoked mapping. All five SQL readers released. |
| Cleanup | Final runs stopped PostgreSQL and removed the ephemeral instance. The HP reported the test port no longer listening. |
| Focused Node regression | 15 passed, 0 failed in scratch; these are separate from the database checks. |

The first Windows attempt timed out waiting for the database launcher, before executing the SQL suite. It stopped and cleaned up. Avoiding inherited output pipes on the child process fixed the launch; the final runner was retested on both hosts.

## Reproduce only on an isolated machine or development container

Use an unprivileged OS account, a trusted PostgreSQL 15+ binary distribution
(`initdb`, `postgres`, `pg_ctl`), a current Node 24 runtime, and an already
installed, trusted absolute directory for the Node `pg` module. Use a private
temporary directory and an unused loopback port 55479. The runner accepts no
connection string and creates a new cluster; it does not reuse a supplied data
directory. Only run reviewed input files. No production credentials, public
listeners, service installation, applicant records, external calls or payments.
Do not use pooled or production databases.

From the isolated branch checkout, run:

```sh
node server/neo-careers/tests/g054_disposable_runtime.cjs --disposable "/absolute/postgres/bin" "$PWD/server/neo-careers" "/absolute/node_modules/pg"
node --test server/neo-careers/sapien-workforce-preview.test.mjs server/neo-careers/g050-discovery.test.mjs server/neo-careers/sapien-work-orders.test.mjs server/neo-careers/sapien-persistent-discovery.test.mjs
```

On Windows use absolute PowerShell paths for the three arguments. The lab
expands only the pinned include files; it does not interpret arbitrary psql
commands. Successful completion must include the cleanup line and exit 0.
If startup, stop, or shutdown is interrupted, verify only this run's cluster
and listener before retrying. Never point cleanup at an unrelated database.

## Limits and release decision

The disposable bootstrap uses synthetic NOLOGIN session identities with
SET SESSION AUTHORIZATION; the access-token verifier is a test fixture. This
is real PostgreSQL, not a live NEOPass login, service grant, externally reachable
MCP endpoint, signed Relay receipt or permission to publish work. The races
cover one contested budget each under the default transaction isolation;
they do not qualify throughput, backup restore or unattended service recovery.

Keep G049, G050, G052, G053 and this draft under review. Resolve the base
mergeability issue, validate dedicated staging logins with a trusted verifier
and explicit Careers service access, review the independent evidence process,
and record independent Relay acceptance before any release. No real funding,
work, applications, public listings or dispatch are authorized by this test.
