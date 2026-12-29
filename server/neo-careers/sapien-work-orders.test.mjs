import test from 'node:test'
import assert from 'node:assert/strict'
import { createSapienWorkOrders } from './sapien-work-orders.mjs'
import { createWorkforcePreview, callDiscovery } from './sapien-workforce-preview.mjs'

function setup() {
  let t = 1000
  const claims = new Map()
  const auth = (name, tenant, scopes, extras = {}) => {
    claims.set(name, { subject: name, tenantId: tenant, audience: 'neo-sapien-preview',
      expiresAt: 10000, scopes, synthetic: true, ...extras })
    return name
  }
  const owner = auth('owner', 'houston', ['sapien:order-create'])
  const budgeter = auth('budgeter', 'houston', ['sapien:budget-review'])
  const reviewer = auth('reviewer', 'houston', ['sapien:order-review'])
  const reader = auth('reader', 'houston', ['sapien:order-read', 'sapien:career-preview', 'sapien:audit'])
  const worker = auth('worker', 'houston', ['sapien:assignment-propose'])
  const other = auth('other', 'austin', ['sapien:order-read', 'sapien:career-preview', 'sapien:audit', 'sapien:order-review'])
  const purposes = []
  const engine = createSapienWorkOrders({ authenticate: c => claims.get(c), now: () => t,
    verifyEvidence: e => { purposes.push(e.purpose); return ![e.evidenceRef, e.budget?.evidenceRef, e.consentRef].includes('bad') } })
  const budget = { tenantId: 'houston', budgetId: 'b1', projectId: 'p1', ceilingCents: 10000,
    evidenceRef: 'budget-proof', expiresAt: 9000 }
  const input = { tenantId: 'houston', orderId: 'o1', projectId: 'p1', budgetId: 'b1',
    backlogRef: 'backlog-1', program: 'neo-houses', title: 'Site inventory research', description: 'Synthetic task',
    employerId: 'neo-houses-example', actorKind: 'human', mode: 'remote', location: 'Houston, TX',
    engagement: 'contract', compensationCents: 6000, expiresAt: 8000 }
  const target = { tenantId: 'houston', orderId: 'o1', evidenceRef: 'review-proof' }
  const start = () => { engine.registerBudget(budgeter, budget); return engine.createDraft(owner, input) }
  return { engine, auth, owner, budgeter, reviewer, reader, worker, other, budget, input,
    target, start, purposes, advance: n => { t = n } }
}

test('budget evidence and independent review are required; no budget is real funding', () => {
  const x = setup(), e = x.engine
  assert.throws(() => createSapienWorkOrders(), /verifiers/)
  assert.throws(() => e.createDraft(x.owner, x.input), /budget/)
  assert.throws(() => e.registerBudget(x.budgeter, { ...x.budget, evidenceRef: 'bad' }), /evidence/)
  const draft = x.start()
  assert.equal(draft.state, 'draft')
  assert.throws(() => e.registerBudget(x.budgeter, { ...x.budget, budgetId: 'b2' }), /duplicate budget/)
  assert.throws(() => e.createDraft(x.owner, { ...x.input, orderId: 'o2' }), /duplicate/)
  assert.throws(() => e.reviewOrder(x.owner, x.target), /access denied/)
  x.auth('owner', 'houston', ['sapien:order-review'])
  assert.throws(() => e.reviewOrder(x.owner, x.target), /independent/)
  x.auth('budgeter', 'houston', ['sapien:order-review'])
  assert.throws(() => e.reviewOrder(x.budgeter, x.target), /independent/)
  assert.throws(() => e.reviewOrder(x.reviewer, { ...x.target, evidenceRef: 'bad' }), /evidence/)
  const result = e.reviewOrder(x.reviewer, x.target)
  assert.equal(result.state, 'review-ready')
  assert.equal(result.spendingAuthorized, false)
  assert.equal(result.publishable, false)
  assert.throws(() => e.reviewOrder(x.reviewer, x.target), /active draft/)
})

test('budget ceiling and duplicate review fail closed; cancellation returns synthetic capacity', () => {
  const x = setup(), e = x.engine
  x.start()
  e.createDraft(x.owner, { ...x.input, orderId: 'o2', backlogRef: 'backlog-2' })
  e.reviewOrder(x.reviewer, x.target)
  assert.throws(() => e.reviewOrder(x.reviewer, { ...x.target, orderId: 'o2' }), /budget exhausted/)
  e.cancel(x.reviewer, x.target)
  assert.throws(() => e.cancel(x.reviewer, x.target))
  assert.throws(() => e.toCareerFixture(x.reader, x.target), /not review-ready/)
  assert.equal(e.reviewOrder(x.reviewer, { ...x.target, orderId: 'o2' }).state, 'review-ready')
})

test('tenant boundaries, token expiry and synthetic status prevent unauthorized access', () => {
  const x = setup(), e = x.engine
  x.start(); e.reviewOrder(x.reviewer, x.target)
  assert.deepEqual(e.listReviewReady(x.other, { tenantId: 'austin' }), [])
  assert.throws(() => e.listReviewReady(x.other, { tenantId: 'houston' }), /access denied/)
  assert.throws(() => e.toCareerFixture(x.other, { ...x.target, tenantId: 'austin' }), /unknown order/)
  assert.throws(() => e.audit(x.other, { tenantId: 'houston' }), /access denied/)
  x.auth('wrong-audience', 'houston', ['sapien:order-read'], { audience: 'different' })
  x.auth('expired', 'houston', ['sapien:order-read'], { expiresAt: 1000 })
  x.auth('live', 'houston', ['sapien:order-read'], { synthetic: false })
  for (const c of ['wrong-audience', 'expired', 'live', 'untrusted']) assert.throws(() => e.listReviewReady(c, { tenantId: 'houston' }), /access denied/)
  x.advance(8000)
  assert.deepEqual(e.listReviewReady(x.reader, { tenantId: 'houston' }), [])
  assert.throws(() => e.toCareerFixture(x.reader, x.target), /expired/)
  assert.throws(() => e.proposeAssignment(x.worker, { ...x.target, consentRef: 'ok' }), /expired/)
})

test('G049 fixture bridge uses independent employer review and cannot authorize work', async () => {
  const x = setup(), e = x.engine
  x.start()
  assert.throws(() => e.toCareerFixture(x.reader, x.target), /not review-ready/)
  e.reviewOrder(x.reviewer, x.target)
  const fixture = e.toCareerFixture(x.reader, x.target)
  assert.equal(fixture.compensation.units, '60.00')
  assert.equal(fixture.id, e.toCareerFixture(x.reader, x.target).id)
  assert.equal(fixture.publishable, false)
  assert.equal('reviewEvidenceRef' in fixture, false)
  const preview = createWorkforcePreview({ reviewEmployerEvidence: () => true })
  assert.throws(() => preview.importExample(fixture), /employer review/)
  await preview.reviewEmployer({ id: fixture.employerId, reviewerId: 'g049-reviewer', evidenceRef: 'example' })
  preview.importExample(fixture)
  const rows = callDiscovery(preview, 'search_opportunities', { location: 'Houston, TX' })
  assert.equal(rows[0].id, fixture.id)
  assert.equal(rows[0].workAuthorized, false)
  assert.throws(() => preview.importExample(fixture), /duplicate/)
})

test('human consent and AI delegation remain distinct, non-authorizing proposals', () => {
  const x = setup(), e = x.engine
  x.start(); e.reviewOrder(x.reviewer, x.target)
  assert.throws(() => e.proposeAssignment(x.worker, { ...x.target, consentRef: 'bad' }), /evidence/)
  const proposal = e.proposeAssignment(x.worker, { ...x.target, consentRef: 'human-proof' })
  assert.equal(proposal.workAuthorized, false)
  assert.equal(proposal.spendingAuthorized, false)
  assert.throws(() => e.proposeAssignment(x.worker, { ...x.target, consentRef: 'human-proof' }), /duplicate/)
  const ai = { ...x.input, orderId: 'o2', backlogRef: 'backlog-2', actorKind: 'ai-service', compensationCents: 2000 }
  assert.throws(() => e.createDraft(x.owner, { ...ai, engagement: 'employment' }), /invalid/)
  assert.throws(() => e.createDraft(x.owner, { ...ai, mode: 'local' }), /invalid/)
  e.createDraft(x.owner, ai)
  e.reviewOrder(x.reviewer, { ...x.target, orderId: 'o2' })
  const ap = e.proposeAssignment(x.worker, { ...x.target, orderId: 'o2', consentRef: 'delegated-proof' })
  assert.equal(ap.actorKind, 'ai-service')
  assert.equal(ap.state, 'review-required')
  assert.ok(x.purposes.includes('human-consent'))
  assert.ok(x.purposes.includes('principal-ai-delegation'))
  assert.ok(e.audit(x.reader, x.target).every(r => r.signed === false && /^[a-f0-9]{64}$/.test(r.digest)))
  assert.equal(e.capabilities().payment, false)
})
