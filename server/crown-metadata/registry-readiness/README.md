# NEO Crown Chain — XChain registry readiness
Status: proposed, non-transactional, not deployed.

This independent Node.js 22+ audit distinguishes the original Counterparty
NOMNI (asset ID 6195210, locked supply 900,000,000, indivisible) from the
separate XChain BTC tick 76954, observed at zero supply and max on 2026-12-19.
A name reservation does **not** transfer balances or imply spendability,
mainnet activation, a price, project membership, or migration.
Do not sum records from the two protocols.

Run:
```sh
node --test server/crown-metadata/registry-readiness/verify.test.mjs
node server/crown-metadata/registry-readiness/verify.mjs
```

This uses three fixed public HTTPS GET endpoints, rejects redirects, sets
timeouts, validates exact expected ledger identifiers, and refuses to infer
membership from issuer metadata. It has no external dependencies, wallets,
credentials, transaction encoder, signer, POST, broadcast, mint, burn,
bridge, deployment or DNS capability. Nothing is scheduled or auto-deployed.

- Counterparty is authoritative; API observation is not independent full-node
  consensus verification. Missing or unexpected identity is unverified.
- Current owner equality is checked on every run, not assumed from a
  fixed address. Ownership drift or nonzero XChain supply needs human review.
- Only a TokenScan API project with the exact expected name reports an
  association; it still does not establish a visible badge. Check the
  browser before reporting native badge restoration.
- Unknown or malformed data is not interpreted as absent. Nonzero exit
  status means review needed; an empty registry can be a valid *readiness*
  baseline, not a successful badge restoration.
- XChain's separate project registry is evaluated conservatively: nonempty
  or unfamiliar registry data needs review. No assumed project membership.

## NEOscan display

The CLI and browser share the exact read-only audit module at
`apps/neoscan/web/registry-audit.mjs`. NEOscan's separate panel displays the
Counterparty authoritative asset and observed XChain identity, owner comparison,
issuer metadata, TokenScan API registry and XChain registry independently.
A browser CORS failure or network error reads as unverified, never zero or empty.
No price, balances or totals are invented. No transaction controls exist.
Run `node --test apps/neoscan/server/registry-panel.test.mjs` for UI-state tests.

## Launch gate

XChain advertises January 1, 2027 for mainnet user actions; recheck docs and
public chain state before any later work. Revalidate the reserved tick,
the Counterparty owner and original supply. Obtain explicit separate
authorization for any signed action. Do not mint or migrate NOMNI to
restore its TokenScan badge. Historical TokenScan listing is controlled
externally; hold on CoinDaddy contact remains in effect.

References:
- https://docs.xchain.io/developer-guide/api-reference
- https://docs.xchain.io/operations/xchain-genesis
- https://docs.xchain.io/protocol/project-registry
- https://tokenscan.io/api

## NEO-owned host production acceptance

Use the existing NEO Edge service rather than introducing a competing public
server. The existing `deploy/neo-edge/Dockerfile` copies
`apps/neoscan/web` into the image; its product-static handler serves
`scan.holytemples.org` and supports the module MIME type. GitHub remains
the source of truth. Do not change DNS or the independent Crown metadata
origin as part of this release.

1. Confirm the selected owned host is connected and qualified: OS/runtime,
   available storage, private management route, existing service listeners,
   deployment identity and rollback baseline. Do not expose a management port.
2. Verify exact reviewed commit, GitHub tests and desktop/mobile acceptance.
3. Stage the existing Edge deployment on a separate private test listener;
   verify the NEOscan HTML, module MIME types, health and read-only status.
   Confirm both public API paths, CORS and degraded-state behavior.
4. Only after acceptance, promote through the existing service routing and
   restart/rollback procedure. Check the actual public page and health path.
   Preserve current TLS/DNS until separate authorized cutover is verified.
5. Retain the previous release for rollback. Never activate a signing,
   migration or wallet path as part of this registry display.

This runbook does not assert a live connection to the NEO-owned host.
The existing TokenScan monitor remains separate.
