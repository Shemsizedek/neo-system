# Relay scoped worker policy: private staging candidate

This directory is inert: no boot hooks, network listeners, credentials, or
production wiring. It only constrains an already authenticated worker to a
short-lived, single-job grant in the private Relay staging environment.

Run `node --test authorize-worker.test.mjs`. Tests use synthetic claims.

Integration after independent review: pass a verifier that checks the approved
staging issuer’s signature, key, and audience. Bind the caller to the fingerprint
returned by verified signed-request authentication, not a caller-supplied header.
Use the active staging grant registry as the source of job and operation rights.
Keep result verification a distinct identity and preserve PostgreSQL lease fencing
and signed receipt verification. No general browser-session token can stand in for
a worker grant. OnWorks remains a disposable worker surface and receives no
dispatcher administrative credentials.

One private acceptance run must check actual issuer enrollment, HTTPS routing,
grant revocation, restart, expired lease recovery, and one persisted signed
receipt before promotion. This candidate does not itself provision that service.
