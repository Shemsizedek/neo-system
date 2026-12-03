# NEO Sapien G002 — Revenue and Tokenomics Integration

Status: Architecture and locally testable calculation foundation; no production activation.

## Commercial revenue streams
1. AI data preparation and annotation contracts.
2. Model evaluation, benchmark and red-team testing.
3. Human verification and quality assurance services.
4. Private knowledge curation and dataset licensing, subject to source rights.
5. NEO Oracle AI API, hosted inference and enterprise usage.
6. Custom model adaptation and managed AI operations.

Revenue is recognized only when collected. Quotes expose direct delivery cost, member labor, operating reserve and operating margin as separate configurable amounts. No fixed percentage split is imposed before actual service unit economics are measured.

## Revenue waterfall
Collected gross revenue, less refunds, taxes, payment fees and direct delivery costs, equals available collected contribution. Approved compensation for accepted member work is then paid, followed by the explicitly budgeted operating reserve. The balance is NEO retained operating revenue.

The waterfall is calculated per currency. BTC, XCP, NOMNI, World Currency and fiat are never added together without a separately sourced conversion quote and timestamp. Uncollected invoices, projected mining output and token index values are not cash.

## Tokenomics alignment
- World Currency (∞): labor pricing and mutual-credit accounting unit. Preserve the existing benchmarks: ∞1 per 10 minutes and ∞33 per standardized labor hour. These are distinct declared benchmarks, not a linear conversion.
- CES levy: existing 0.09% rate applies only to eligible CES mutual-credit transactions. It is not a blanket levy on customer revenue, fiat payroll, BTC mining revenue or NOMNI index values.
- NOMNI: preserve the 900,000,000 indivisible asset supply and independent market/index function. NOMNI is not a wage unit, guaranteed redemption peg, payroll promise or recruitment reward.
- BTC/XCP: settlement/protocol assets only under separately quoted and authorized customer contracts. This package performs no automatic conversion.
- Orange Chip: no automatic entitlement, yield, dividend, fee discount or member compensation. Any benefit requires authorization under its governing instrument and eligibility registry.
- NEO Crown Chain: retain cryptographic contribution/payment evidence references and digests; keep member identity and task contents off-chain. No chain broadcast is performed by G002.
- NEO Books: production posting must use balanced double-entry entries and distinguish labor obligations, mutual-credit liabilities, cash and token balances.

## Member compensation
Members are paid for accepted, verified work against a rate disclosed before task acceptance. Compensation is recorded as an obligation when earned and paid only through an approved settlement process. Rejection reasons and appeals are recorded. Recruitment, downline, joining, referral-volume and mandatory-purchase compensation are prohibited.

## G002 implementation scope
- server/neo-sapien/economics.mjs: integer-only quote, waterfall, member earnings, CES levy and evidence helpers.
- server/neo-sapien/economics.test.mjs: automated unit tests.
- server/neo-sapien/schema.sql: proposed relational schema; migration not applied.
- No token issuance, wallet signing, Bitcoin/Counterparty broadcasting, member payouts, or NOMNI methodology changes.