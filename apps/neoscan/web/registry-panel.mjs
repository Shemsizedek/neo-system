import { audit } from './registry-audit.mjs';

const quantity = v => typeof v === 'string' && /^\d+$/.test(v)
  ? v.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : 'Unavailable';
const tokenScanStatus = {
  empty: 'No project reported by API',
  reported_exact_project: 'Expected project reported; visible badge not verified',
  other_projects_reported: 'Different project reported; review required',
  unknown: 'Unavailable / unverified',
};
const reserveStatus = {
  consistent_with_name_reservation: 'Consistent with name reservation',
  review_required: 'Review required',
  unknown: 'Unavailable / unverified',
};
const xchainRegistry = {empty:'No project or registry reported',review_required:'Review required',unknown:'Unavailable / unverified'};

export function renderRegistry(doc, result) {
  const set = (id, value) => {const el=doc.getElementById(id); if(el)el.textContent=value;};
  const a=result?.authority, x=result?.xchainIdentity;
  const verified=a?.state==='verified_expected_identity';
  set('registryCpSupply', verified ? quantity(a.supply) : 'Unavailable');
  set('registryCpState', verified ? 'Original locked, indivisible asset — API verified' : 'Counterparty identity unavailable / unverified');
  set('registryCpOwner', verified && a.owner ? a.owner : 'Unavailable');
  set('registryTokenScan', tokenScanStatus[result?.tokenScanRegistry?.state] || tokenScanStatus.unknown);
  set('registryXcSupply', quantity(x?.observedSupply));
  set('registryXcState', reserveStatus[x?.state] || reserveStatus.unknown);
  set('registryXcOwner', x?.owner || 'Unavailable');
  set('registryOwners', x?.ownerMatchesCounterparty === true ? 'Owner addresses match'
    : x?.ownerMatchesCounterparty === false ? 'Owner addresses differ — review required' : 'Owner comparison unavailable');
  set('registryXcProject', xchainRegistry[x?.registry] || xchainRegistry.unknown);
  set('registryMetadata', result?.canonicalMetadata?.state === 'expected_project_and_pointer'
    ? 'Expected issuer metadata verified' : 'Issuer metadata unavailable / unverified');
  const when=result?.observedAt;
  set('registryStatus', when && !Number.isNaN(Date.parse(when))
    ? (result.readiness==='read_only_baseline_verified'?'Baseline verified':'Review required')+' · '+new Date(when).toLocaleString()
    : 'Registry check unavailable; refresh to retry.');
}

export function mountRegistry(doc, runAudit=audit) {
  const root=doc.getElementById('nomniRegistry');
  const button=doc.getElementById('registryRefresh');
  if(!root || !button)return;
  let running=false;
  const refresh=async()=>{
    if(running)return;
    running=true; button.disabled=true; root.setAttribute('aria-busy','true');
    const status=doc.getElementById('registryStatus');
    if(status)status.textContent='Checking public sources…';
    try {renderRegistry(doc,await runAudit());}
    catch {renderRegistry(doc,null);}
    finally {running=false; button.disabled=false;root.setAttribute('aria-busy','false');}
  };
  button.addEventListener('click',refresh);
  return refresh();
}

if(typeof document!=='undefined')mountRegistry(document);
