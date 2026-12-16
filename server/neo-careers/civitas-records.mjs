import { createHash } from 'node:crypto';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const HASH = /^[a-f0-9]{64}$/;
const AMOUNT = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,8})?$/;
const EVIDENCE_KINDS = new Set([
  'deed', 'title-report', 'lease', 'owner-authorization', 'permit',
  'inspection', 'survey', 'photo', 'work-record', 'agreement', 'other'
]);

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validId = value => typeof value === 'string' && ID.test(value);
const cleanText = (value, max = 240) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const copy = value => structuredClone(value);
const decimalUnits = value => {
  if (typeof value !== 'string' || !AMOUNT.test(value) || Number(value) <= 0) throw new TypeError('positive decimal amount required');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100000000n + BigInt((fraction + '00000000').slice(0, 8));
};

function evidenceReferences(input, label) {
  if (!Array.isArray(input)) throw new TypeError(label + ' must be an array');
  return input.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('invalid evidence reference');
    const allowedKinds = label === 'ownershipEvidence'
      ? new Set(['deed', 'title-report', 'lease', 'owner-authorization'])
      : label === 'permitEvidence'
        ? new Set(['permit', 'inspection'])
        : EVIDENCE_KINDS;
    if (!validId(item.id) || !allowedKinds.has(item.kind)) throw new TypeError('invalid evidence id or kind for ' + label);
    if (!cleanText(item.reference, 500) || !HASH.test(item.sha256 || '')) throw new TypeError('evidence reference and SHA-256 digest required');
    return Object.freeze({
      id: item.id, kind: item.kind, reference: item.reference.trim(),
      sha256: item.sha256, source: cleanText(item.source, 120) ? item.source.trim() : 'unspecified'
    });
  });
}

export function createCivitasRecords({ now = () => Date.now(), authenticator, verifyReconciliationSource } = {}) {
  const participants = new Map();
  const sites = new Map();
  const milestones = new Map();
  const wageEntries = new Map();
  const housingCredits = new Map();
  const partners = new Map();
  const reconciliations = new Map();
  const audit = [];
  let auditSequence = 0;

  const timestamp = () => new Date(now()).toISOString();
  const authorize = (session, action, resourceOwnerId) => {
    if (!authenticator || typeof authenticator.authorize !== 'function') throw new Error('NEOPass authenticator not configured');
    const grant = authenticator.authorize({ session, action, resourceOwnerId });
    if (!grant.allowed) throw new Error('unauthorized: ' + grant.reason);
    return grant.subject;
  };
  const appendAudit = (type, entityId, actorId, payload) => {
    const event = {
      sequence: ++auditSequence, type, entityId, actorId,
      occurredAt: timestamp(), payloadDigest: digest(payload)
    };
    audit.push(Object.freeze({ ...event, digest: digest(event) }));
  };
  const requireKnownParticipant = id => {
    if (!participants.has(id)) throw new Error('unknown participant');
    return participants.get(id);
  };
  const requireKnownSite = id => {
    if (!sites.has(id)) throw new Error('unknown housing site');
    return sites.get(id);
  };

  function registerParticipant({ session, id, displayLabel, jurisdiction, housingPriority = 'homeless-first' } = {}) {
    const subjectId = authorize(session, 'participant.enroll.self', session?.subject);
    if (!validId(id) || !cleanText(displayLabel, 80) || !cleanText(jurisdiction, 120)) {
      throw new TypeError('participant id, display label and jurisdiction required');
    }
    if (!['homeless-first', 'standard'].includes(housingPriority)) throw new TypeError('invalid housing priority');
    if (participants.has(id)) throw new Error('duplicate participant');
    if ([...participants.values()].some(item => item.subjectId === subjectId)) throw new Error('subject already linked');
    const record = Object.freeze({
      id, subjectId, displayLabel: displayLabel.trim(), jurisdiction: jurisdiction.trim(),
      housingPriority, housingPriorityStatus: 'pending-review',
      identityStatus: 'neopass-session-verified-at-enrollment',
      consentStatus: 'pending', participantStatus: 'pending-consent',
      createdAt: timestamp()
    });
    participants.set(id, record);
    appendAudit('participant.registered', id, subjectId, record);
    return copy(record);
  }

  function recordParticipantConsent({ session, participantId, consentReference } = {}) {
    const current = requireKnownParticipant(participantId);
    const actor = authorize(session, 'participant.read.self', current.subjectId);
    if (!cleanText(consentReference, 500)) throw new TypeError('consent record reference required');
    const updated = Object.freeze({
      ...current, consentStatus: 'submitted-pending-review', consentReference: consentReference.trim(),
      participantStatus: 'pending-consent-review', consentRecordedAt: timestamp()
    });
    participants.set(participantId, updated);
    appendAudit('participant.consent-submitted', participantId, actor, { consentReference: digest(consentReference) });
    return copy(updated);
  }

  function reviewParticipantConsent({ session, participantId, decision } = {}) {
    const current = requireKnownParticipant(participantId);
    const reviewerId = authorize(session, 'participant.consent.verify');
    if (reviewerId === current.subjectId) throw new Error('independent consent reviewer required');
    if (!['pending', 'verified', 'rejected'].includes(decision)) throw new TypeError('invalid consent review decision');
    const updated = Object.freeze({
      ...current,
      consentStatus: decision === 'verified' ? 'verified' : decision === 'rejected' ? 'rejected' : 'pending-review',
      participantStatus: decision === 'verified' ? 'enrolled' : decision === 'rejected' ? 'pending-consent' : 'pending-consent-review',
      consentVerifiedBy: decision === 'verified' ? reviewerId : null,
      consentVerifiedAt: decision === 'verified' ? timestamp() : null,
      consentLastReviewedAt: timestamp()
    });
    participants.set(participantId, updated);
    appendAudit('participant.consent-reviewed', participantId, reviewerId, { decision });
    return copy(updated);
  }

  function listParticipants({ session, participantId } = {}) {
    if (participantId) {
      const participant = requireKnownParticipant(participantId);
      authorize(session, 'participant.read.self', participant.subjectId);
      return [copy(participant)];
    }
    authorize(session, 'participant.read.any');
    return [...participants.values()].map(copy);
  }

  function registerHousingSite({
    session, id, address, jurisdiction, ownershipClaimReference,
    parcelReference = null, ownershipEvidence = [], permitEvidence = []
  } = {}) {
    const submittedBy = authorize(session, 'housing-site.register');
    if (!validId(id) || !cleanText(address, 300) || !cleanText(jurisdiction, 120) ||
        !cleanText(ownershipClaimReference, 500)) {
      throw new TypeError('site id, address, jurisdiction and ownership claim reference required');
    }
    if (sites.has(id)) throw new Error('duplicate housing site');
    const ownership = evidenceReferences(ownershipEvidence, 'ownershipEvidence');
    const permits = evidenceReferences(permitEvidence, 'permitEvidence');
    const record = Object.freeze({
      id, address: address.trim(), jurisdiction: jurisdiction.trim(),
      parcelReference: cleanText(parcelReference, 160) ? parcelReference.trim() : null,
      ownershipClaimReference: ownershipClaimReference.trim(), submittedBy,
      ownershipEvidence: Object.freeze(ownership), permitEvidence: Object.freeze(permits),
      ownershipStatus: 'pending-review', permitStatus: 'pending-review',
      siteStatus: ownership.length || permits.length ? 'submitted-pending-review' : 'pending-evidence',
      verifiedAt: null, verifiedBy: null, createdAt: timestamp()
    });
    sites.set(id, record);
    appendAudit('housing-site.registered', id, submittedBy, record);
    return copy(record);
  }

  function reviewHousingSite({ session, siteId, ownershipDecision, permitDecision } = {}) {
    const current = requireKnownSite(siteId);
    const reviewerId = authorize(session, 'housing-site.verify');
    if (reviewerId === current.submittedBy) throw new Error('independent reviewer required');
    const decisions = ['pending', 'verified', 'rejected'];
    if (!decisions.includes(ownershipDecision) || !decisions.includes(permitDecision)) throw new TypeError('invalid site review decision');
    if (ownershipDecision === 'verified' && current.ownershipEvidence.length === 0) throw new Error('ownership evidence required');
    if (permitDecision === 'verified' && current.permitEvidence.length === 0) throw new Error('permit evidence required');
    const rejected = ownershipDecision === 'rejected' || permitDecision === 'rejected';
    const verified = ownershipDecision === 'verified' && permitDecision === 'verified';
    const updated = Object.freeze({
      ...current,
      ownershipStatus: ownershipDecision === 'verified' ? 'review-verified' : ownershipDecision,
      permitStatus: permitDecision === 'verified' ? 'review-verified' : permitDecision,
      siteStatus: rejected ? 'rejected' : verified ? 'review-verified' : 'pending-review',
      verifiedAt: verified ? timestamp() : null, verifiedBy: verified ? reviewerId : null,
      lastReviewedAt: timestamp(), lastReviewedBy: reviewerId
    });
    sites.set(siteId, updated);
    appendAudit('housing-site.reviewed', siteId, reviewerId, { ownershipDecision, permitDecision, siteStatus: updated.siteStatus });
    return copy(updated);
  }

  function listHousingSites({ session } = {}) {
    authorize(session, 'housing-site.read');
    return [...sites.values()].map(copy);
  }

  function addConstructionMilestone({
    session, id, siteId, participantId, milestoneType, description, evidence = []
  } = {}) {
    if (!validId(id) || !cleanText(milestoneType, 60) || !cleanText(description, 1000)) {
      throw new TypeError('milestone id, type and description required');
    }
    const site = requireKnownSite(siteId);
    if (site.siteStatus !== 'review-verified') throw new Error('independently review-verified site ownership and permit evidence required before construction');
    const participant = requireKnownParticipant(participantId);
    if (participant.participantStatus !== 'enrolled') throw new Error('participant consent and enrollment required');
    if (milestones.has(id)) throw new Error('duplicate construction milestone');
    const selfGrant = authenticator?.authorize?.({
      session, action: 'milestone.submit.self', resourceOwnerId: participant.subjectId
    });
    let submittedBy;
    if (selfGrant?.allowed) {
      submittedBy = selfGrant.subject;
    } else {
      const siteGrant = authenticator?.authorize?.({ session, action: 'milestone.submit.site' });
      if (siteGrant?.allowed) submittedBy = siteGrant.subject;
      else throw new Error('unauthorized: ' + (selfGrant?.reason === 'resource_owner_mismatch' ? selfGrant.reason : siteGrant?.reason ?? 'untrusted_session'));
    }
    const references = evidenceReferences(evidence, 'evidence');
    if (references.length === 0) throw new Error('verifiable evidence reference required');
    const record = Object.freeze({
      id, siteId, participantId, milestoneType, description: description.trim(), submittedBy,
      evidence: Object.freeze(references), status: 'submitted-pending-verification',
      verifierId: null, verifiedAt: null, officialInspectionReference: null, createdAt: timestamp()
    });
    milestones.set(id, record);
    appendAudit('construction-milestone.submitted', id, submittedBy, record);
    return copy(record);
  }

  function reviewConstructionMilestone({ session, milestoneId, decision, officialInspectionReference = null } = {}) {
    const current = milestones.get(milestoneId);
    if (!current) throw new Error('unknown construction milestone');
    const reviewerId = authorize(session, 'milestone.verify');
    if (reviewerId === current.submittedBy) throw new Error('independent milestone verifier required');
    if (!['pending', 'verified', 'rejected'].includes(decision)) throw new TypeError('invalid milestone decision');
    const updated = Object.freeze({
      ...current,
      status: decision === 'verified' ? 'review-verified' : decision === 'rejected' ? 'rejected' : 'pending-verification',
      verifierId: decision === 'verified' ? reviewerId : null,
      verifiedAt: decision === 'verified' ? timestamp() : null,
      officialInspectionReference: cleanText(officialInspectionReference, 500) ? officialInspectionReference.trim() : null,
      lastReviewedAt: timestamp()
    });
    milestones.set(milestoneId, updated);
    appendAudit('construction-milestone.reviewed', milestoneId, reviewerId, { decision, officialInspectionReference });
    return copy(updated);
  }

  function listConstructionMilestones({ session, participantId } = {}) {
    if (participantId) {
      const participant = requireKnownParticipant(participantId);
      authorize(session, 'milestone.read.self', participant.subjectId);
      return [...milestones.values()].filter(item => item.participantId === participantId).map(copy);
    }
    authorize(session, 'milestone.read.any');
    return [...milestones.values()].map(copy);
  }

  function appendWageEntry({
    session, id, idempotencyKey, participantId, amount, currency, jurisdiction, sourceReference
  } = {}) {
    const recordedBy = authorize(session, 'ledger.record');
    if (!validId(id) || !validId(idempotencyKey) || !cleanText(currency, 3) ||
        !/^[A-Z]{3}$/.test(currency) || !cleanText(jurisdiction, 120) || !cleanText(sourceReference, 500)) {
      throw new TypeError('wage entry identifiers, ISO currency, jurisdiction and source reference required');
    }
    const participant = requireKnownParticipant(participantId);
    if (participant.participantStatus !== 'enrolled') throw new Error('participant enrollment and consent required');
    const units = decimalUnits(amount);
    if (wageEntries.has(id) || [...wageEntries.values()].some(item => item.idempotencyKey === idempotencyKey)) {
      throw new Error('duplicate wage entry or idempotency key');
    }
    const record = Object.freeze({
      id, idempotencyKey, participantId, amount, currency, jurisdiction: jurisdiction.trim(),
      sourceReference: sourceReference.trim(), recordedBy, status: 'recorded-unreconciled',
      paymentStatus: 'not-executed', releaseEnabled: false, legalReviewStatus: 'not-assessed',
      createdAt: timestamp(), amountUnits: units.toString()
    });
    wageEntries.set(id, record);
    appendAudit('wage-ledger.entry-recorded', id, recordedBy, record);
    return copy(record);
  }

  function appendHousingCreditEntry({
    session, id, idempotencyKey, participantId, units, unitCode = 'HOUSING_CREDIT', siteId, sourceReference
  } = {}) {
    const recordedBy = authorize(session, 'ledger.record');
    if (!validId(id) || !validId(idempotencyKey) || !/^[A-Z][A-Z0-9_]{1,31}$/.test(unitCode) ||
        !cleanText(sourceReference, 500)) {
      throw new TypeError('housing-credit identifiers, unit code and source reference required');
    }
    const participant = requireKnownParticipant(participantId);
    if (participant.participantStatus !== 'enrolled') throw new Error('participant enrollment and consent required');
    if (siteId !== undefined && siteId !== null) requireKnownSite(siteId);
    const amountUnits = decimalUnits(units);
    if (housingCredits.has(id) || [...housingCredits.values()].some(item => item.idempotencyKey === idempotencyKey)) {
      throw new Error('duplicate housing-credit entry or idempotency key');
    }
    const record = Object.freeze({
      id, idempotencyKey, participantId, units, unitCode, siteId: siteId ?? null,
      sourceReference: sourceReference.trim(), recordedBy, status: 'recorded-unreconciled',
      usdValue: null, deedEquity: false, redeemable: false, transferEnabled: false,
      createdAt: timestamp(), amountUnits: amountUnits.toString()
    });
    housingCredits.set(id, record);
    appendAudit('housing-credit-ledger.entry-recorded', id, recordedBy, record);
    return copy(record);
  }

  async function reconcileLedger({ session, id, ledger, source, sourceRecords } = {}) {
    const reviewerId = authorize(session, 'ledger.reconcile');
    if (!validId(id) || !['wages', 'housing-credits'].includes(ledger) ||
        !source || typeof source !== 'object' || !cleanText(source.system, 120) ||
        !cleanText(source.recordSetReference, 500) || !Array.isArray(sourceRecords)) {
      throw new TypeError('reconciliation id, ledger, independent source and records required');
    }
    if (reconciliations.has(id)) throw new Error('duplicate reconciliation');
    if (typeof verifyReconciliationSource !== 'function') {
      return Object.freeze({ ok: false, status: 'blocked', reason: 'independent_source_verifier_not_configured' });
    }
    const sourceRecordsDigest = digest(sourceRecords);
    let proof;
    try {
      proof = await verifyReconciliationSource({ ledger, source, sourceRecords, sourceRecordsDigest });
    } catch {
      return Object.freeze({ ok: false, status: 'blocked', reason: 'independent_source_verification_failed' });
    }
    if (proof?.authenticated !== true || proof?.independent !== true) {
      return Object.freeze({ ok: false, status: 'blocked', reason: 'source_not_independently_authenticated' });
    }

    const local = [...(ledger === 'wages' ? wageEntries : housingCredits).values()];
    const externalByKey = new Map();
    const duplicateExternalKeys = new Set();
    const discrepancies = [];
    for (const entry of sourceRecords) {
      if (!entry || !validId(entry.idempotencyKey)) {
        discrepancies.push({ reason: 'invalid_external_record' });
        continue;
      }
      if (externalByKey.has(entry.idempotencyKey)) duplicateExternalKeys.add(entry.idempotencyKey);
      externalByKey.set(entry.idempotencyKey, entry);
    }
    const matched = [];
    for (const entry of local) {
      const external = externalByKey.get(entry.idempotencyKey);
      if (!external) {
        discrepancies.push({ id: entry.id, reason: 'missing_external_record' });
        continue;
      }
      if (duplicateExternalKeys.has(entry.idempotencyKey)) {
        discrepancies.push({ id: entry.id, reason: 'duplicate_external_record' });
        continue;
      }
      let same = false;
      try {
        same = ledger === 'wages'
          ? decimalUnits(String(external.amount)) === decimalUnits(entry.amount) && external.currency === entry.currency
          : decimalUnits(String(external.units)) === decimalUnits(entry.units) && external.unitCode === entry.unitCode;
      } catch {
        same = false;
      }
      if (!same || external.sourceReference !== entry.sourceReference) {
        discrepancies.push({ id: entry.id, reason: 'amount_currency_or_source_mismatch' });
      } else {
        matched.push(entry.id);
      }
    }
    for (const key of externalByKey.keys()) {
      if (!local.some(entry => entry.idempotencyKey === key)) discrepancies.push({ idempotencyKey: key, reason: 'unexpected_external_record' });
    }
    const result = Object.freeze({
      id, ledger, sourceSystem: source.system, sourceRecordSetReference: source.recordSetReference,
      sourceRecordsDigest, sourceAuthenticated: true, independentSource: true,
      matchedEntryIds: Object.freeze(matched), discrepancies: Object.freeze(discrepancies),
      status: discrepancies.length === 0 ? 'reconciled' : 'discrepancy',
      paymentExecution: false, tokenTransferExecution: false, createdAt: timestamp()
    });
    reconciliations.set(id, result);
    appendAudit('ledger.reconciled', id, reviewerId, {
      ledger, sourceSystem: source.system, status: result.status,
      matchedCount: matched.length, discrepancyCount: discrepancies.length, sourceRecordsDigest
    });
    return copy(result);
  }

  function listLedgerEntries({ session, ledger, participantId } = {}) {
    const store = ledger === 'wages' ? wageEntries : ledger === 'housing-credits' ? housingCredits : null;
    if (!store) throw new TypeError('ledger must be wages or housing-credits');
    if (participantId) {
      const participant = requireKnownParticipant(participantId);
      authorize(session, 'ledger.read.self', participant.subjectId);
      return [...store.values()].filter(item => item.participantId === participantId).map(copy);
    }
    authorize(session, 'ledger.read.any');
    return [...store.values()].map(copy);
  }

  function registerPartner({
    session, id, organizationName, jurisdiction, partnerType, authorizedSignatoryReference,
    agreementReference, agreementSha256, effectiveAt, expiresAt
  } = {}) {
    const submittedBy = authorize(session, 'partner.submit');
    if (!validId(id) || !cleanText(organizationName, 200) || !cleanText(jurisdiction, 120) ||
        !['government', 'nonprofit', 'community-organization', 'other'].includes(partnerType) ||
        !cleanText(authorizedSignatoryReference, 500) || !cleanText(agreementReference, 500) ||
        !HASH.test(agreementSha256 || '')) {
      throw new TypeError('partner identity, jurisdiction, signatory and agreement evidence required');
    }
    const start = Date.parse(effectiveAt);
    const end = Date.parse(expiresAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new TypeError('valid agreement effective and expiry dates required');
    if (partners.has(id)) throw new Error('duplicate partner');
    const record = Object.freeze({
      id, organizationName: organizationName.trim(), jurisdiction: jurisdiction.trim(), partnerType,
      authorizedSignatoryReference: authorizedSignatoryReference.trim(),
      agreementReference: agreementReference.trim(), agreementSha256,
      effectiveAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString(),
      submittedBy, authorityStatus: 'pending-review', agreementStatus: 'pending-review',
      partnerStatus: 'submitted-pending-verification', verifiedBy: null, verifiedAt: null,
      createdAt: timestamp()
    });
    partners.set(id, record);
    appendAudit('partner.registered', id, submittedBy, record);
    return copy(record);
  }

  function reviewPartner({ session, partnerId, authorityDecision, agreementDecision } = {}) {
    const current = partners.get(partnerId);
    if (!current) throw new Error('unknown partner');
    const reviewerId = authorize(session, 'partner.verify');
    if (reviewerId === current.submittedBy) throw new Error('independent partner reviewer required');
    if (!['pending', 'verified', 'rejected'].includes(authorityDecision) ||
        !['pending', 'verified', 'rejected'].includes(agreementDecision)) throw new TypeError('invalid partner review decision');
    const rejected = authorityDecision === 'rejected' || agreementDecision === 'rejected';
    const verified = authorityDecision === 'verified' && agreementDecision === 'verified';
    const currentTime = new Date(now()).getTime();
    const effective = Date.parse(current.effectiveAt);
    const expiry = Date.parse(current.expiresAt);
    const partnerStatus = rejected ? 'rejected'
      : !verified ? 'pending-review'
      : currentTime < effective ? 'review-approved-not-effective'
      : currentTime >= expiry ? 'expired'
      : 'review-approved-pending-activation';
    const updated = Object.freeze({
      ...current,
      authorityStatus: authorityDecision === 'verified' ? 'review-verified' : authorityDecision,
      agreementStatus: agreementDecision === 'verified' ? 'review-verified' : agreementDecision,
      partnerStatus, verifiedBy: verified ? reviewerId : null,
      verifiedAt: verified ? timestamp() : null, lastReviewedAt: timestamp()
    });
    partners.set(partnerId, updated);
    appendAudit('partner.reviewed', partnerId, reviewerId, { authorityDecision, agreementDecision, partnerStatus });
    return copy(updated);
  }

  function listPartners({ session } = {}) {
    authorize(session, 'partner.read');
    return [...partners.values()].map(copy);
  }

  function listAuditEvents({ session } = {}) {
    authorize(session, 'audit.read');
    return audit.map(copy);
  }

  return Object.freeze({
    registerParticipant, recordParticipantConsent, reviewParticipantConsent, listParticipants,
    registerHousingSite, reviewHousingSite, listHousingSites,
    addConstructionMilestone, reviewConstructionMilestone, listConstructionMilestones,
    appendWageEntry, appendHousingCreditEntry, listLedgerEntries, reconcileLedger,
    registerPartner, reviewPartner, listPartners, listAuditEvents,
    capabilities() {
      return Object.freeze({
        storage: 'memory-only',
        authenticatorConfigured: Boolean(authenticator && typeof authenticator.authorize === 'function'),
        liveNeopassConnectionVerified: false,
        participantDatabaseConnected: false,
        housingEvidenceReviewWorkflowAvailable: true,
        externalOwnershipAuthorityConnected: false,
        externalPermitAuthorityConnected: false,
        milestoneEvidenceReviewWorkflowAvailable: true,
        wagePaymentExecution: false,
        housingCreditTransfers: false,
        deedEquityCreation: false,
        partnerAgreementReviewWorkflowAvailable: true,
        externalPartnerAuthorityRegistryConnected: false,
        reconciliationVerifierConfigured: typeof verifyReconciliationSource === 'function'
      });
    }
  });
}
