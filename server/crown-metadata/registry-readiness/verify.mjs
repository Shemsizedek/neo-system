import { pathToFileURL } from 'node:url';

export const EXPECTED = Object.freeze({
  asset: 'NOMNI', assetId: '6195210',
  issuer: '1NySA74g62Mr28Unp4uCxwtQv9FkD7AVpk',
  supply: '900000000', project: 'NEO Crown Chain Project',
  xchainTickId: 76954,
});
export const URLS = Object.freeze({
  counterparty: 'https://tokenscan.io/api/asset/NOMNI',
  metadata: 'https://crown.holytemples.org/assets/NOMNI/tokenscan.json',
  xchain: 'https://explorer.xchain.io/BTC/api/token/NOMNI',
});

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonempty = v => typeof v === 'string' && v.length > 0;
const uint = v => typeof v === 'string' && /^(0|[1-9][0-9]*)$/.test(v)
  ? v : Number.isSafeInteger(v) && v >= 0 ? String(v) : null;

async function readJson(url, fetchImpl) {
  try {
    const res = await fetchImpl(url, {
      method: 'GET', redirect: 'error',
      headers: {Accept: 'application/json'},
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return {ok: false, error: 'HTTP ' + res.status};
    if (!/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type') || ''))
      return {ok: false, error: 'non-JSON response'};
    const data = await res.json();
    return isObject(data) ? {ok: true, data} : {ok: false, error: 'invalid JSON object'};
  } catch {
    return {ok: false, error: 'request or JSON failure'};
  }
}

function registryStatus(projects) {
  if (!Array.isArray(projects) || projects.some(p => !isObject(p) || !nonempty(p.name)))
    return 'unknown';
  if (projects.some(p => p.name === EXPECTED.project)) return 'reported_exact_project';
  return projects.length ? 'other_projects_reported' : 'empty';
}

export function assess({counterparty, metadata, xchain}) {
  const cp = counterparty.ok ? counterparty.data : null;
  const md = metadata.ok ? metadata.data : null;
  const xc = xchain.ok ? xchain.data : null;
  const cpValid = cp && cp.asset === EXPECTED.asset && uint(cp.asset_id) === EXPECTED.assetId &&
    cp.issuer === EXPECTED.issuer && uint(cp.supply) === EXPECTED.supply &&
    cp.locked === true && cp.divisible === false && nonempty(cp.owner);
  const metadataValid = md && md.asset === EXPECTED.asset && md.project === EXPECTED.project &&
    cpValid && cp.description === URLS.metadata;
  const tickValid = xc && xc.info?.coin === 'BTC' && xc.info?.tick === EXPECTED.asset &&
    uint(xc.info.tick_id) === String(EXPECTED.xchainTickId) &&
    xc.info.decimals === 0 && nonempty(xc.info.owner) &&
    uint(xc.supply?.current) !== null && uint(xc.supply?.max) !== null;
  const sameOwner = cpValid && tickValid ? cp.owner === xc.info.owner : null;
  const reserved = tickValid && sameOwner === true &&
    uint(xc.supply.current) === '0' && uint(xc.supply.max) === '0';
  const cpRegistry = cpValid ? registryStatus(cp.projects) : 'unknown';
  const xchainRegistry = tickValid && Array.isArray(xc.projects)
    ? xc.projects.length === 0 && xc.registry === null ? 'empty' : 'review_required'
    : 'unknown';

  return {
    schema: 'neo.crown.registry-readiness.v1',
    mode: 'read-only',
    authority: {
      protocol: 'Counterparty', asset: EXPECTED.asset,
      state: cpValid ? 'verified_expected_identity' : 'unverified',
      source: URLS.counterparty, assetId: cpValid ? EXPECTED.assetId : null,
      owner: cpValid ? cp.owner : null, supply: cpValid ? EXPECTED.supply : null,
      locked: cpValid ? true : null, divisible: cpValid ? false : null,
    },
    canonicalMetadata: {
      state: metadataValid ? 'expected_project_and_pointer' : 'unverified',
      source: URLS.metadata, project: metadataValid ? EXPECTED.project : null,
    },
    tokenScanRegistry: {
      state: cpRegistry,
      // An API association does not prove a badge actually renders in the browser.
      visibleBadge: 'not_checked',
    },
    xchainIdentity: {
      protocol: 'XChain', source: URLS.xchain,
      state: reserved ? 'consistent_with_name_reservation'
        : !xchain.ok ? 'unknown' : 'review_required',
      tickId: tickValid ? EXPECTED.xchainTickId : null,
      owner: tickValid ? xc.info.owner : null,
      ownerMatchesCounterparty: sameOwner,
      observedSupply: tickValid ? uint(xc.supply.current) : null,
      observedMaxSupply: tickValid ? uint(xc.supply.max) : null,
      registry: xchainRegistry,
      userActionsEnabled: 'not_checked',
      includeInCounterpartySupply: false,
    },
    readiness: cpValid && metadataValid && reserved && cpRegistry === 'empty' &&
      xchainRegistry === 'empty' ? 'read_only_baseline_verified' : 'review_required',
    errors: Object.fromEntries(Object.entries({counterparty,metadata,xchain})
      .filter(([,r]) => !r.ok).map(([key,r]) => [key,r.error])),
  };
}

export async function audit(fetchImpl = fetch) {
  const entries = await Promise.all(Object.entries(URLS).map(async ([key,url]) =>
    [key, await readJson(url, fetchImpl)]));
  return {observedAt: new Date().toISOString(), ...assess(Object.fromEntries(entries))};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await audit();
  console.log(JSON.stringify(result, null, 2));
  if (result.readiness !== 'read_only_baseline_verified') process.exitCode = 1;
}
