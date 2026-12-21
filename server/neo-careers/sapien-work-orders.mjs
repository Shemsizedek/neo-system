import { createHash } from 'node:crypto'
import { createCareerTask } from './contracts.mjs'

const ID = /^[A-Za-z0-9_-]{1,80}$/
const id = v => typeof v === 'string' && ID.test(v)
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const amount = v => Number.isSafeInteger(v) && v > 0
const key = (...parts) => parts.join(':')
const dollars = v => { const n = BigInt(v); return String(n / 100n) + '.' + String(n % 100n).padStart(2, '0') }
const frozen = v => Object.freeze(v)
const programs = frozen(['neo-houses', 'neo-holy-stewards', 'neo-developments', 'neo-node-operations'])
const previewFlags = frozen({ synthetic: true, publishable: false, workAuthorized: false, spendingAuthorized: false })
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex')

// Offline review engine. The host must inject independently trusted, synchronous
// authentication and evidence verification; this module has no live auth/payment capability.
export function createSapienWorkOrders({ authenticate, verifyEvidence, now = Date.now } = {}) {
  if (typeof authenticate !== 'function' || typeof verifyEvidence !== 'function') throw new Error('trusted verifiers required')
  const budgets = new Map(), orders = new Map(), proposals = new Map()
  const receipts = []
  const clock = () => {
    const t = now()
    if (!Number.isSafeInteger(t) || t < 0) throw new Error('invalid clock')
    return t
  }
  function principal(credential, tenantId, scope) {
    if (!id(tenantId)) throw new Error('invalid tenant')
    const p = authenticate(credential)
    if (!p || !id(p.subject) || p.tenantId !== tenantId || p.audience !== 'neo-sapien-preview' ||
        p.synthetic !== true || !Number.isSafeInteger(p.expiresAt) || p.expiresAt <= clock() ||
        !Array.isArray(p.scopes) || !p.scopes.includes(scope)) throw new Error('access denied')
    return p.subject
  }
  function evidence(purpose, payload) {
    if (verifyEvidence(frozen({ purpose, ...payload, synthetic: true })) !== true) throw new Error('evidence not accepted')
  }
  function receipt(action, tenantId, actor, record) {
    const payload = frozen({ action, tenantId, actor, recordDigest: hash(record), time: clock(), sequence: receipts.length + 1 })
    receipts.push(frozen({ ...payload, digest: hash(payload), signed: false }))
  }
  function getOrder(tenantId, orderId) {
    if (!id(orderId)) throw new Error('invalid order')
    const o = orders.get(key(tenantId, orderId))
    if (!o) throw new Error('unknown order')
    return o
  }
  const assertActive = o => {
    if (o.state !== 'review-ready' || o.expiresAt <= clock()) throw new Error('order not review-ready or expired')
  }
  return frozen({
    registerBudget(credential, { tenantId, budgetId, projectId, ceilingCents, evidenceRef, expiresAt }) {
      const actor = principal(credential, tenantId, 'sapien:budget-review')
      if (![budgetId, projectId, evidenceRef].every(id) || !amount(ceilingCents) ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= clock()) throw new Error('invalid synthetic budget')
      const k = key(tenantId, budgetId)
      if (budgets.has(k) || [...budgets.values()].some(b => b.tenantId === tenantId && b.evidenceRef === evidenceRef)) throw new Error('duplicate budget or evidence')
      const b = frozen({ tenantId, budgetId, projectId, ceilingCents, reservedCents: 0,
        evidenceRef, expiresAt, reviewer: actor, ...previewFlags })
      evidence('budget-review', { budget: b })
      budgets.set(k, b)
      receipt('budget-reviewed', tenantId, actor, b)
      return b
    },
    createDraft(credential, input) {
      const { tenantId, orderId, projectId, budgetId, backlogRef, program, title, description,
        actorKind, mode, location, engagement, compensationCents, expiresAt, employerId } = input
      const actor = principal(credential, tenantId, 'sapien:order-create')
      if (![orderId, projectId, budgetId, backlogRef, employerId].every(id) ||
          !programs.includes(program) || !['human', 'ai-service'].includes(actorKind) ||
          !['remote', 'local', 'hybrid'].includes(mode) || !text(location, 120) ||
          !['contract', 'employment'].includes(engagement) ||
          (actorKind === 'ai-service' && (engagement !== 'contract' || mode !== 'remote')) ||
          !amount(compensationCents) || !Number.isSafeInteger(expiresAt) || expiresAt <= clock())
        throw new Error('invalid work order')
      const k = key(tenantId, orderId)
      if (orders.has(k) || [...orders.values()].some(o => o.tenantId === tenantId && o.projectId === projectId && o.backlogRef === backlogRef))
        throw new Error('duplicate backlog or order')
      const b = budgets.get(key(tenantId, budgetId))
      if (!b || b.projectId !== projectId || b.expiresAt < expiresAt || compensationCents > b.ceilingCents)
        throw new Error('budget missing or incompatible')
      // Reuse the existing Careers validation contract; never claim funds are held.
      const task = createCareerTask({ id: orderId, title, description, employerId, kind: engagement,
        jurisdiction: location, compensation: { asset: 'USD', units: dollars(compensationCents),
          fiatReference: 'Synthetic USD budget estimate; no funds held or wages offered' } })
      const o = frozen({ tenantId, orderId, projectId, budgetId, backlogRef, program,
        title: task.title, description: task.description, employerId, actorKind, mode, location,
        engagement, compensationCents, expiresAt, createdBy: actor, state: 'draft', ...previewFlags })
      orders.set(k, o)
      receipt('draft-created', tenantId, actor, o)
      return o
    },
    reviewOrder(credential, { tenantId, orderId, evidenceRef }) {
      const actor = principal(credential, tenantId, 'sapien:order-review')
      const o = getOrder(tenantId, orderId)
      if (!id(evidenceRef) || o.state !== 'draft' || o.createdBy === actor || o.expiresAt <= clock())
        throw new Error('independent active draft review required')
      const bk = key(tenantId, o.budgetId), b = budgets.get(bk)
      if (!b || b.reviewer === actor || b.expiresAt <= clock() ||
          o.compensationCents > b.ceilingCents - b.reservedCents) throw new Error('budget exhausted or reviewer not independent')
      evidence('order-review', { order: o, reviewer: actor, evidenceRef })
      budgets.set(bk, frozen({ ...b, reservedCents: b.reservedCents + o.compensationCents }))
      const reviewed = frozen({ ...o, reviewer: actor, reviewEvidenceRef: evidenceRef, state: 'review-ready' })
      orders.set(key(tenantId, orderId), reviewed)
      receipt('order-reviewed', tenantId, actor, reviewed)
      return reviewed
    },
    listReviewReady(credential, { tenantId }) {
      principal(credential, tenantId, 'sapien:order-read')
      const t = clock()
      return [...orders.values()].filter(o => o.tenantId === tenantId && o.state === 'review-ready' && o.expiresAt > t)
    },
    // Explicit operator-only bridge to G049's importExample contract.
    // Importing a fixture is not publication; G049 performs its own employer review.
    toCareerFixture(credential, { tenantId, orderId }) {
      principal(credential, tenantId, 'sapien:career-preview')
      const o = getOrder(tenantId, orderId)
      assertActive(o)
      const stableId = 'sapien-' + hash([tenantId, orderId]).slice(0, 48)
      return frozen({ id: stableId, sourceId: stableId, source: 'synthetic', employerId: o.employerId,
        title: o.title, description: o.description, kind: o.engagement, actor: o.actorKind,
        mode: o.mode, location: o.location, jurisdiction: o.location,
        compensation: frozen({ asset: 'USD', units: dollars(o.compensationCents),
          fiatReference: 'Synthetic estimate only; no funds held' }), ...previewFlags })
    },
    proposeAssignment(credential, { tenantId, orderId, consentRef }) {
      const actor = principal(credential, tenantId, 'sapien:assignment-propose')
      const o = getOrder(tenantId, orderId)
      assertActive(o)
      if (!id(consentRef) || actor === o.createdBy || actor === o.reviewer) throw new Error('independent consent required')
      const pk = key(tenantId, orderId, actor)
      if (proposals.has(pk)) throw new Error('duplicate assignment proposal')
      // For ai-service this evidence must demonstrate a human/legal principal's
      // authorization of the bounded service, not an AI's self-authorization.
      evidence(o.actorKind === 'human' ? 'human-consent' : 'principal-ai-delegation',
        { order: o, principal: actor, consentRef })
      const p = frozen({ tenantId, orderId, principal: actor, actorKind: o.actorKind,
        state: 'review-required', ...previewFlags })
      proposals.set(pk, p)
      receipt('assignment-proposed', tenantId, actor, p)
      return p
    },
    cancel(credential, { tenantId, orderId }) {
      const actor = principal(credential, tenantId, 'sapien:order-review')
      const o = getOrder(tenantId, orderId)
      if (o.state === 'cancelled' || actor === o.createdBy) throw new Error('independent cancellation required')
      if (o.state === 'review-ready') {
        const bk = key(tenantId, o.budgetId), b = budgets.get(bk)
        budgets.set(bk, frozen({ ...b, reservedCents: b.reservedCents - o.compensationCents }))
      }
      const cancelled = frozen({ ...o, state: 'cancelled' })
      orders.set(key(tenantId, orderId), cancelled)
      receipt('order-cancelled', tenantId, actor, cancelled)
      return cancelled
    },
    audit(credential, { tenantId }) {
      principal(credential, tenantId, 'sapien:audit')
      return receipts.filter(r => r.tenantId === tenantId)
    },
    capabilities() { return frozen({ ...previewFlags, persistence: false, liveAuthentication: false, payment: false }) }
  })
}
