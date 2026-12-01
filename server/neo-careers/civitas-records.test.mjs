import test from 'node:test';
import assert from 'node:assert/strict';
import { createNeoPassAuthenticator } from './neopass-auth.mjs';
import { createCivitasRecords } from './civitas-records.mjs';

const issuer = 'https://identity.example.org';
const audience = 'neo-careers';
const jwksUri = 'https://identity.example.org/.well-known/jwks.json';
const now = () => Date.parse('2026-12-01T12:00:00.000Z');
const nowSeconds = Math.floor(now() / 1000);
const sha = 'a'.repeat(64);
const evidence = (id, kind = 'deed') => ({ id, kind, reference: 'evidence://vault/' + id, sha256: sha, source: 'owner-submitted' });

function harness({ verifyReconciliationSource } = {}) {
  const roles = new Map();
  const tokenClaims = new Map();
  const authenticator = createNeoPassAuthenticator({
    issuer, audience, jwksUri,
    verifySignedToken: async token => tokenClaims.get(token),
    resolveRoles: async ({ subject }) => roles.get(subject) ?? [],
    now
  });
  const records = createCivitasRecords({ now, authenticator, verifyReconciliationSource });
  async function login(subject, assignedRoles) {
    roles.set(subject, assignedRoles);
    const token = ('test-access-token-' + subject).padEnd(48, 'x');
    tokenClaims.set(token, { iss: issuer, aud: audience, sub: subject, iat: nowSeconds - 1, exp: nowSeconds + 3600 });
    const result = await authenticator.authenticate(token);
    assert.equal(result.ok, true);
    return result.session;
  }
  return { records, authenticator, login };
}

async function enrollParticipant(h) {
  const session = await h.login('np-sub-1', ['participant']);
  h.records.registerParticipant({
    session, id: 'participant-1', displayLabel: 'Builder One', jurisdiction: 'US-NC'
  });
  h.records.recordParticipantConsent({
    session, participantId: 'participant-1', consentReference: 'consent-vault-1'
  });
  const consentReviewer = await h.login('consent-reviewer-1', ['participant-reviewer']);
  h.records.reviewParticipantConsent({
    session: consentReviewer, participantId: 'participant-1', decision: 'verified'
  });
  return session;
}

async function verifiedSite(h, id = 'site-1') {
  const steward = await h.login('steward-' + id, ['site-steward']);
  h.records.registerHousingSite({
    session: steward, id, address: '101 Example Road', jurisdiction: 'US-NC',
    ownershipClaimReference: 'claim-' + id,
    ownershipEvidence: [evidence('deed-' + id, 'deed')],
    permitEvidence: [evidence('permit-' + id, 'permit')]
  });
  const verifier = await h.login('verifier-' + id, ['evidence-verifier']);
  const site = h.records.reviewHousingSite({
    session: verifier, siteId: id, ownershipDecision: 'verified', permitDecision: 'verified'
  });
  return { site, steward, verifier };
}

test('participant enrollment is NEOPass-session-bound and homeless-first by default', async () => {
  const h = harness();
  const session = await h.login('np-sub-1', ['participant']);
  const record = h.records.registerParticipant({
    session, id: 'participant-1', displayLabel: 'Builder One', jurisdiction: 'US-NC'
  });
  assert.equal(record.housingPriority, 'homeless-first');
  assert.equal(record.housingPriorityStatus, 'pending-review');
  assert.equal(record.identityStatus, 'neopass-session-verified-at-enrollment');
  assert.equal(record.consentStatus, 'pending');
  assert.equal(h.records.capabilities().participantDatabaseConnected, false);
  assert.equal(h.records.capabilities().liveNeopassConnectionVerified, false);
});

test('untrusted callers cannot enroll participants or read private participant records', () => {
  const h = harness();
  assert.throws(() => h.records.registerParticipant({
    session: { subject: 'fake-subject' }, id: 'participant-1', displayLabel: 'Fake', jurisdiction: 'US-NC'
  }), /unauthorized: untrusted_session/);
});

test('participant subject cannot be linked to duplicate participant records', async () => {
  const h = harness();
  const session = await h.login('np-sub-1', ['participant']);
  h.records.registerParticipant({ session, id: 'participant-1', displayLabel: 'Builder One', jurisdiction: 'US-NC' });
  assert.throws(() => h.records.registerParticipant({
    session, id: 'participant-2', displayLabel: 'Duplicate', jurisdiction: 'US-NC'
  }), /subject already linked/);
});

test('participant consent requires a separate reviewer before enrollment', async () => {
  const h = harness();
  const participant = await h.login('np-sub-consent', ['participant']);
  h.records.registerParticipant({
    session: participant, id: 'participant-consent', displayLabel: 'Consent Pending', jurisdiction: 'US-NC'
  });
  h.records.recordParticipantConsent({
    session: participant, participantId: 'participant-consent', consentReference: 'consent-vault-pending'
  });
  assert.throws(() => h.records.reviewParticipantConsent({
    session: participant, participantId: 'participant-consent', decision: 'verified'
  }), /unauthorized: insufficient_role/);
  const reviewer = await h.login('participant-reviewer', ['participant-reviewer']);
  const reviewed = h.records.reviewParticipantConsent({
    session: reviewer, participantId: 'participant-consent', decision: 'verified'
  });
  assert.equal(reviewed.consentStatus, 'verified');
  assert.equal(reviewed.participantStatus, 'enrolled');
});

test('consent is required before participant work can be recorded', async () => {
  const h = harness();
  const session = await h.login('np-sub-1', ['participant']);
  h.records.registerParticipant({ session, id: 'participant-1', displayLabel: 'Builder One', jurisdiction: 'US-NC' });
  await verifiedSite(h);
  assert.throws(() => h.records.addConstructionMilestone({
    session, id: 'mile-1', siteId: 'site-1', participantId: 'participant-1',
    milestoneType: 'foundation', description: 'Foundation work', evidence: [evidence('photo-1', 'photo')]
  }), /participant consent and enrollment required/);
});

test('housing site evidence stays pending until an independent verifier approves both evidence classes', async () => {
  const h = harness();
  const { site, steward, verifier } = await verifiedSite(h);
  assert.equal(site.siteStatus, 'review-verified');
  assert.equal(h.records.listHousingSites({ session: steward })[0].verifiedBy, verifier.subject);
  assert.throws(() => h.records.reviewHousingSite({
    session: steward, siteId: 'site-1', ownershipDecision: 'verified', permitDecision: 'verified'
  }), /unauthorized: insufficient_role/);
});

test('housing-site evidence types are separated between ownership and permits', async () => {
  const h = harness();
  const steward = await h.login('steward-site-kinds', ['site-steward']);
  assert.throws(() => h.records.registerHousingSite({
    session: steward, id: 'site-kinds', address: '1 Example Way', jurisdiction: 'US-NC',
    ownershipClaimReference: 'claim-kinds', ownershipEvidence: [evidence('photo-not-deed', 'photo')]
  }), /invalid evidence id or kind for ownershipEvidence/);
  assert.throws(() => h.records.registerHousingSite({
    session: steward, id: 'site-kinds-2', address: '2 Example Way', jurisdiction: 'US-NC',
    ownershipClaimReference: 'claim-kinds-2', permitEvidence: [evidence('deed-not-permit', 'deed')]
  }), /invalid evidence id or kind for permitEvidence/);
});

test('site ownership or permit verification cannot pass without the corresponding evidence', async () => {
  const h = harness();
  const steward = await h.login('steward-site-2', ['site-steward']);
  h.records.registerHousingSite({
    session: steward, id: 'site-2', address: '22 Sample Street', jurisdiction: 'US-TX',
    ownershipClaimReference: 'claim-2'
  });
  const verifier = await h.login('verifier-site-2', ['evidence-verifier']);
  assert.throws(() => h.records.reviewHousingSite({
    session: verifier, siteId: 'site-2', ownershipDecision: 'verified', permitDecision: 'pending'
  }), /ownership evidence required/);
});

test('construction milestones require an enrolled participant, verified site and evidence', async () => {
  const h = harness();
  const participantSession = await enrollParticipant(h);
  await verifiedSite(h, 'site-3');
  const milestone = h.records.addConstructionMilestone({
    session: participantSession, id: 'mile-3', siteId: 'site-3', participantId: 'participant-1',
    milestoneType: 'foundation', description: 'Foundation work submitted',
    evidence: [evidence('photo-3', 'photo')]
  });
  assert.equal(milestone.status, 'submitted-pending-verification');
  const verifier = await h.login('inspector-3', ['evidence-verifier']);
  const verified = h.records.reviewConstructionMilestone({
    session: verifier, milestoneId: 'mile-3', decision: 'verified',
    officialInspectionReference: 'inspection-ref-3'
  });
  assert.equal(verified.status, 'review-verified');
  assert.equal(verified.officialInspectionReference, 'inspection-ref-3');
});

test('participant cannot submit milestones for another participant', async () => {
  const h = harness();
  const participantSession = await enrollParticipant(h);
  await verifiedSite(h, 'site-4');
  const secondSession = await h.login('np-sub-2', ['participant']);
  h.records.registerParticipant({
    session: secondSession, id: 'participant-2', displayLabel: 'Builder Two', jurisdiction: 'US-NC'
  });
  h.records.recordParticipantConsent({
    session: secondSession, participantId: 'participant-2', consentReference: 'consent-vault-2'
  });
  h.records.reviewParticipantConsent({
    session: await h.login('consent-reviewer-2', ['participant-reviewer']),
    participantId: 'participant-2', decision: 'verified'
  });
  assert.throws(() => h.records.addConstructionMilestone({
    session: participantSession, id: 'mile-4', siteId: 'site-4', participantId: 'participant-2',
    milestoneType: 'foundation', description: 'Unauthorized work', evidence: [evidence('photo-4', 'photo')]
  }), /unauthorized: resource_owner_mismatch/);
});

test('wage and housing-credit ledgers are separate and cannot execute payments or create deed equity', async () => {
  const h = harness();
  await enrollParticipant(h);
  const payroll = await h.login('payroll-reviewer-1', ['payroll-reviewer']);
  const wage = h.records.appendWageEntry({
    session: payroll, id: 'wage-1', idempotencyKey: 'wage-key-1', participantId: 'participant-1',
    amount: '125.00', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-1'
  });
  const credit = h.records.appendHousingCreditEntry({
    session: payroll, id: 'credit-1', idempotencyKey: 'credit-key-1', participantId: 'participant-1',
    units: '4.5', sourceReference: 'credit-ref-1'
  });
  assert.equal(wage.paymentStatus, 'not-executed');
  assert.equal(wage.releaseEnabled, false);
  assert.equal(credit.usdValue, null);
  assert.equal(credit.deedEquity, false);
  assert.equal(credit.transferEnabled, false);
  assert.deepEqual(h.records.listLedgerEntries({ session: payroll, ledger: 'wages' }).map(x => x.id), ['wage-1']);
  assert.deepEqual(h.records.listLedgerEntries({
    session: await h.login('np-sub-1', ['participant']), ledger: 'housing-credits', participantId: 'participant-1'
  }).map(x => x.id), ['credit-1']);
});

test('ledger idempotency keys reject duplicate obligations', async () => {
  const h = harness();
  await enrollParticipant(h);
  const payroll = await h.login('payroll-reviewer-1', ['payroll-reviewer']);
  const proposal = {
    session: payroll, id: 'wage-2', idempotencyKey: 'same-key', participantId: 'participant-1',
    amount: '25', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-2'
  };
  h.records.appendWageEntry(proposal);
  assert.throws(() => h.records.appendWageEntry({ ...proposal, id: 'wage-3' }), /duplicate wage entry/);
});

test('reconciliation is blocked without an independent source verifier', async () => {
  const h = harness();
  const payroll = await h.login('payroll-reviewer-1', ['payroll-reviewer']);
  const result = await h.records.reconcileLedger({
    session: payroll, id: 'recon-1', ledger: 'wages',
    source: { system: 'bank-ledger', recordSetReference: 'statement-1' }, sourceRecords: []
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'independent_source_verifier_not_configured');
});

test('reconciliation compares independently authenticated external records', async () => {
  const h = harness({
    verifyReconciliationSource: async () => ({ authenticated: true, independent: true, sourceId: 'bank-feed-1' })
  });
  await enrollParticipant(h);
  const payroll = await h.login('payroll-reviewer-1', ['payroll-reviewer']);
  h.records.appendWageEntry({
    session: payroll, id: 'wage-4', idempotencyKey: 'wage-key-4', participantId: 'participant-1',
    amount: '125.00', currency: 'USD', jurisdiction: 'US-NC', sourceReference: 'payroll-ref-4'
  });
  const result = await h.records.reconcileLedger({
    session: payroll, id: 'recon-2', ledger: 'wages',
    source: { system: 'bank-ledger', recordSetReference: 'statement-4' },
    sourceRecords: [{
      idempotencyKey: 'wage-key-4', amount: '125', currency: 'USD', sourceReference: 'payroll-ref-4'
    }]
  });
  assert.equal(result.status, 'reconciled');
  assert.equal(result.sourceAuthenticated, true);
  assert.equal(result.paymentExecution, false);
});

test('government and nonprofit partner agreements require separate submission and reviewer roles', async () => {
  const h = harness();
  const contact = await h.login('partner-contact-1', ['partner-contact']);
  h.records.registerPartner({
    session: contact, id: 'partner-1', organizationName: 'Example County Housing Office',
    jurisdiction: 'US-NC', partnerType: 'government',
    authorizedSignatoryReference: 'signatory-record-1',
    agreementReference: 'agreement-vault-1', agreementSha256: sha,
    effectiveAt: '2026-11-01T00:00:00.000Z', expiresAt: '2027-11-01T00:00:00.000Z'
  });
  const reviewer = await h.login('partner-reviewer-1', ['partner-reviewer']);
  const active = h.records.reviewPartner({
    session: reviewer, partnerId: 'partner-1',
    authorityDecision: 'verified', agreementDecision: 'verified'
  });
  assert.equal(active.partnerStatus, 'review-approved-pending-activation');
  assert.equal(h.records.listPartners({ session: reviewer })[0].verifiedBy, reviewer.subject);
});

test('audit trail is administrator-only and exposes digests rather than evidence contents', async () => {
  const h = harness();
  const participant = await h.login('np-sub-1', ['participant']);
  h.records.registerParticipant({ session: participant, id: 'participant-1', displayLabel: 'Builder One', jurisdiction: 'US-NC' });
  assert.throws(() => h.records.listAuditEvents({ session: participant }), /unauthorized: insufficient_role/);
  const admin = await h.login('admin-1', ['administrator']);
  const events = h.records.listAuditEvents({ session: admin });
  assert.equal(events.length, 1);
  assert.match(events[0].digest, /^[a-f0-9]{64}$/);
  assert.equal(events[0].payloadDigest.length, 64);
});
