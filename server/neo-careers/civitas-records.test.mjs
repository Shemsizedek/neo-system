import test from 'node:test';
import assert from 'node:assert/strict';
import { createCivitasRecords } from './civitas-records.mjs';

const sha = 'a'.repeat(64);
const evidence = (id, kind = 'deed') => ({ id, kind, reference: 'evidence://vault/' + id, sha256: sha, source: 'owner-submitted' });
function seeded(options = {}) {
  const records = createCivitasRecords({ now: () => Date.parse('2026-12-01T12:00:00.000Z'), ...options });
  records.registerParticipant({ id: 'participant-1', subjectId: 'np-sub-1', displayLabel: 'Builder One', jurisdiction: 'US-NC' });
  return records;
}

test('participant records default to homeless-first but remain unverified and draft', () => {
  const records = seeded();
  const [participant] = records.listParticipants();
  assert.equal(participant.housingPriority, 'homeless-first');
  assert.equal(participant.housingPriorityStatus, 'pending-review');
  assert.equal(participant.identityStatus, 'pending-neopass-verification');
  assert.equal(participant.participantStatus, 'draft');
  assert.equal(records.capabilities().participantDatabaseConnected, false);
});

test('participant subject and record identifiers cannot be duplicated', () => {
  const records = seeded();
  assert.throws(() => records.registerParticipant({
    id: 'participant-2', subjectId: 'np-sub-1', displayLabel: 'Duplicate', jurisdiction: 'US-NC'
  }), /subject already linked/);
});

test('housing site evidence remains pending until an independent reviewer approves both evidence classes', () => {
  const records = seeded();
  records.registerHousingSite({
    id: 'site-1', address: '101 Example Road', jurisdiction: 'US-NC',
    ownershipClaimReference: 'claim-1', submittedBy: 'steward-1',
    ownershipEvidence: [evidence('deed-1', 'deed')],
    permitEvidence: [evidence('permit-1', 'permit')]
  });
  assert.equal(records.listHousingSites()[0].siteStatus, 'submitted-pending-review');
  assert.throws(() => records.reviewHousingSite({
    siteId: 'site-1', reviewerId: 'steward-1', ownershipDecision: 'verified', permitDecision: 'verified'
  }), /independent reviewer/);
  const reviewed = records.reviewHousingSite({
    siteId: 'site-1', reviewerId: 'reviewer-1', ownershipDecision: 'verified', permitDecision: 'verified'
  });
  assert.equal(reviewed.siteStatus, 'verified');
  assert.equal(reviewed.verifiedBy, 'reviewer-1');
});

test('site ownership or permit verification cannot pass without its evidence references', () => {
  const records = seeded();
  records.registerHousingSite({
    id: 'site-2', address: '22 Sample Street', jurisdiction: 'US-TX',
    ownershipClaimReference: 'claim-2', submittedBy: 'steward-2'
  });
  assert.throws(() => records.reviewHousingSite({
    siteId: 'site-2', reviewerId: 'reviewer-2', ownershipDecision: 'verified', permitDecision: 'pending'
  }), /ownership evidence required/);
});

test('construction milestones require a registered site, participant and evidence', () => {
  const records = seeded();
  records.registerHousingSite({
    id: 'site-3', address: '9 Build Lane', jurisdiction: 'US-NC',
    ownershipClaimReference: 'claim-3', submittedBy: 'steward-3'
  });
  assert.throws(() => records.addConstructionMilestone({
    id: 'mile-1', siteId: 'site-3', participantId: 'participant-1',
    milestoneType: 'foundation', description: 'Foundation completed', submittedBy: 'participant-1'
  }), /evidence reference required/);
  const milestone = records.addConstructionMilestone({
    id: 'mile-2', siteId: 'site-3', participantId: 'participant-1',
    milestoneType: 'foundation', description: 'Foundation work submitted',
    submittedBy: 'participant-1', evidence: [evidence('photo-1', 'photo')]
  });
  assert.equal(milestone.status, 'submitted-pending-verification');
  assert.throws(() => records.reviewConstructionMilestone({
    milestoneId: 'mile-2', reviewerId: 'participant-1', decision: 'verified'
  }), /independent milestone verifier/);
  const verified = records.reviewConstructionMilestone({
    milestoneId: 'mile-2', reviewerId: 'inspector-1', decision: 'verified', officialInspectionReference: 'inspection-ref-1'
  });
  assert.equal(verified.status, 'verified');
  assert.equal(verified.officialInspectionReference, 'inspection-ref-1');
});

test('wage and housing-credit ledgers are separate and cannot execute payments or create deed equity', () => {
  const records = seeded();
  const wage = records.appendWageEntry({
    id: 'wage-1', idempotencyKey: 'wage-key-1', participantId: 'participant-1',
    amount: '125.00', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-1'
  });
  const credit = records.appendHousingCreditEntry({
    id: 'credit-1', idempotencyKey: 'credit-key-1', participantId: 'participant-1',
    units: '4.5', siteId: null, sourceReference: 'credit-ref-1'
  });
  assert.equal(wage.paymentStatus, 'not-executed');
  assert.equal(wage.releaseEnabled, false);
  assert.equal(credit.usdValue, null);
  assert.equal(credit.deedEquity, false);
  assert.equal(credit.transferEnabled, false);
  assert.deepEqual(records.listLedgerEntries({ ledger: 'wages' }).map(x => x.id), ['wage-1']);
  assert.deepEqual(records.listLedgerEntries({ ledger: 'housing-credits' }).map(x => x.id), ['credit-1']);
});

test('ledger idempotency keys reject duplicate obligations', () => {
  const records = seeded();
  const proposal = {
    id: 'wage-2', idempotencyKey: 'same-key', participantId: 'participant-1',
    amount: '25', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-2'
  };
  records.appendWageEntry(proposal);
  assert.throws(() => records.appendWageEntry({ ...proposal, id: 'wage-3' }), /duplicate wage entry/);
});

test('reconciliation is blocked without an independent source verifier', async () => {
  const records = seeded();
  const result = await records.reconcileLedger({
    id: 'recon-1', ledger: 'wages', reviewerId: 'reviewer-1',
    source: { system: 'bank-ledger', recordSetReference: 'statement-1' }, sourceRecords: []
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'independent_source_verifier_not_configured');
});

test('reconciliation compares independently authenticated external records', async () => {
  const records = seeded({
    verifyReconciliationSource: async () => ({ authenticated: true, independent: true, sourceId: 'bank-feed-1' })
  });
  records.appendWageEntry({
    id: 'wage-4', idempotencyKey: 'wage-key-4', participantId: 'participant-1',
    amount: '125.00', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-4'
  });
  const result = await records.reconcileLedger({
    id: 'recon-2', ledger: 'wages', reviewerId: 'payroll-reviewer-1',
    source: { system: 'bank-ledger', recordSetReference: 'statement-4' },
    sourceRecords: [{
      idempotencyKey: 'wage-key-4', amount: '125', currency: 'USD', sourceReference: 'payroll-ref-4'
    }]
  });
  assert.equal(result.status, 'reconciled');
  assert.equal(result.sourceAuthenticated, true);
  assert.equal(result.paymentExecution, false);
});

test('partner agreement remains pending until authority and agreement are independently reviewed', () => {
  const records = seeded();
  records.registerPartner({
    id: 'partner-1', organizationName: 'Example County Housing Office',
    jurisdiction: 'US-NC', partnerType: 'government',
    authorizedSignatoryReference: 'signatory-record-1',
    agreementReference: 'agreement-vault-1', agreementSha256: sha,
    effectiveAt: '2026-11-01T00:00:00.000Z', expiresAt: '2027-11-01T00:00:00.000Z',
    submittedBy: 'partner-contact-1'
  });
  assert.equal(records.listPartners()[0].partnerStatus, 'submitted-pending-verification');
  assert.throws(() => records.reviewPartner({
    partnerId: 'partner-1', reviewerId: 'partner-contact-1',
    authorityDecision: 'verified', agreementDecision: 'verified'
  }), /independent partner reviewer/);
  const active = records.reviewPartner({
    partnerId: 'partner-1', reviewerId: 'partner-reviewer-1',
    authorityDecision: 'verified', agreementDecision: 'verified'
  });
  assert.equal(active.partnerStatus, 'active');
});

test('audit trail is append-only and exposes digests rather than evidence contents', () => {
  const records = seeded();
  const events = records.listAuditEvents();
  assert.equal(events.length, 1);
  assert.match(events[0].digest, /^[a-f0-9]{64}$/);
  assert.equal(events[0].payloadDigest.length, 64);
});
