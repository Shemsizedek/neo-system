# NEO Nuwaubian Rune Registry — Gate 058 Review Candidate

Record ID: p144-nuwaubian-runes-review-001
Date: 2026-12-10
Status: REVIEW CANDIDATE — NOT CANONICALLY RATIFIED
Provenance: Existing NEO doctrine registry at `data/noology/nuwaubian-runes-rekai-gisd-registry.md` (2026-08-29) and owner-reported working conversation. Original glyph chart, per-card image binaries and full transcript not transferred or independently verified.
Source-of-truth: GitHub `Shemsizedek/neo-system`; approved content only, mirrored with hashes to independent stores after review. This file does not supersede the existing registry.

## 25-rune candidate sequence
| # | Working name | Core working meaning | Orientation / review notes |
|---|---|---|---|
| 1 | Nasuf | Self | Opposite for reverse requires owner verification |
| 2 | Sharukuf | Unity / partnership | Reverse requires verification |
| 3 | Rawuh | Messenger / spirit | Reverse requires verification |
| 4 | Hen | Inherited pathways | Reverse requires verification |
| 5 | Gawu | Change and growth | Reverse requires verification |
| 6 | Sarun | Secret / mystic transformation | Eye of Horus / Udjat artwork substitution reported; original glyph must remain separately preserved |
| 7 | Ka'Wuh | Difficulty / limitation | Variant Ka'wub in working materials; no silent normalization |
| 8 | Batul | Hero | Existing registry says reverse Villain; chat image request later indicates reverse Cowardice. CONFLICT — owner approval needed |
| 9 | Dafu | Power | Same-form / as-above-so-below, treat orientation-invariant pending primary evidence review |
| 10 | Istahraas | Emotional control / intelligence | Reverse requires verification |
| 11 | Mamluk | Successful fulfillment | Reverse requires verification |
| 12 | Faruh | Light, joy, happiness | Reverse requires verification |
| 13 | Hasud | Harvest | Reverse requires verification |
| 14 | Faatuh | Opening, clarity, fire | Reverse requires verification |
| 15 | Mujahud | Spirit, battles, wars | Reverse requires verification |
| 16 | Zaru | Fertility, birth, development | Reverse requires verification |
| 17 | Harukhant | Transition and movement | Working variant Harukant; do not silently merge |
| 18 | Sabub | Conducting powers and water | Reverse requires verification |
| 19 | Matur | Elemental power, fire, Creator | Reverse requires verification |
| 20 | Safur | Journey, union, communication | Reverse requires verification |
| 21 | Bab | Gateway to higher realms | Separate from Najuh; reverse or non-action rule unresolved |
| 22 | Najuh | Results, breakthroughs, transformation | Separate from Bab |
| 23 | Bagum | Winter, stillness, powerlessness | Reverse requires verification |
| 24 | Hayuh | Life force and wholeness | NON-REVERSIBLE; circular glyph bisected by line |
| 25 | Blank Card | Unknown, destiny, beginning and end | NON-REVERSIBLE; blank rune |

## Canonical data contract (proposed)
Every item shall contain `id`, `sequence`, `displayName`, `nameVariants[]`, `uprightMeaning[]`, `reversedMeaning[] | null`, `orientationRule` (`REVERSED` | `INVARIANT` | `NO_REVERSE` | `UNVERIFIED`), `originalGlyphAssetId`, `derivativeArtworkAssetIds[]`, `sourceIds[]`, `ownerApproval`, `reviewAck`, `version`, and `contentSha256`. Null means unverified, not an invented opposite.

## Relay distribution and independence
- NEO Algo / NEO Oracle: ingest validated JSON records after the review gate.
- NEOsync: reconcile SHA-256 hashes and canonical version; reject unreviewed overwrite.
- GISD/GISS: read-only curriculum/portfolio projection.
- Neotherapy and commerce: spiritual/cultural/creative assets; no unsupported clinical efficacy assertions.
- Google Drive: Relay review packet and artifact references.
- Notion: gate decision log and provenance index.
- Dropbox: backup of registry, original image files and checksums.
- GitLab: verified repo mirror after project identity and authorization are established.
- GitBook: approved public-facing documentation projection only.

No blind two-way mirroring. Each replica stores source commit, version, digest, readback receipt, timestamp and status. Queue retries on provider failure; preserve local/source copies. A provider outage may defer a replica, never authorize bypass of independent review.

## Outstanding reviews
1. Compare full original chart against 25 entries, including exact spelling and glyphs.
2. Resolve Batul reversed meaning conflict (Villain vs Cowardice).
3. Resolve Ka'Wuh / Ka'wub and Harukhant / Harukant labels.
4. Validate Dafu invariant, Hayuh no reverse, Blank no reverse and Bab/Najuh separation.
5. Authenticate each card image binary, original glyph asset and image hash.
6. Obtain independent reviewer ACK before promoting to approved canonical state.
7. Verify each destination write and readback before claiming synchronization or deployment.
