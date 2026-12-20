import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPECTED, URLS, assess, audit } from './verify.mjs';

const ok = data => ({ok:true,data});
const failure = {ok:false,error:'HTTP 503'};
function fixture() {
  return {
    counterparty:ok({asset:'NOMNI',asset_id:6195210,issuer:EXPECTED.issuer,
      owner:'owner-current',supply:900000000,locked:true,divisible:false,
      description:URLS.metadata,projects:[]}),
    metadata:ok({asset:'NOMNI',project:EXPECTED.project}),
    xchain:ok({info:{coin:'BTC',tick:'NOMNI',tick_id:76954,owner:'owner-current',decimals:0},
      supply:{current:'0',max:'0'},projects:[],registry:null})
  };
}
test('baseline separates reserved identity from authoritative supply',()=>{
  const r=assess(fixture());
  assert.equal(r.readiness,'read_only_baseline_verified');
  assert.equal(r.authority.supply,'900000000');
  assert.equal(r.xchainIdentity.observedSupply,'0');
  assert.equal(r.xchainIdentity.includeInCounterpartySupply,false);
  assert.equal(r.tokenScanRegistry.state,'empty');
  assert.equal(r.tokenScanRegistry.visibleBadge,'not_checked');
});
test('canonical project alone is not native membership',()=>{
  const r=assess(fixture());
  assert.equal(r.canonicalMetadata.project,EXPECTED.project);
  assert.equal(r.tokenScanRegistry.state,'empty');
});
test('reported TokenScan matching project is not verified visual badge',()=>{
  const f=fixture(); f.counterparty.data.projects=[{name:EXPECTED.project,site:'https://holytemples.org'}];
  const r=assess(f); assert.equal(r.tokenScanRegistry.state,'reported_exact_project');
  assert.equal(r.tokenScanRegistry.visibleBadge,'not_checked');
  assert.equal(r.readiness,'review_required');
});
test('other projects and malformed project data remain distinct',()=>{
  const f=fixture(); f.counterparty.data.projects=[{name:'Rare Pepe'}];
  assert.equal(assess(f).tokenScanRegistry.state,'other_projects_reported');
  assert.equal(assess(f).readiness,'review_required');
  f.counterparty.data.projects=[{}];
  assert.equal(assess(f).tokenScanRegistry.state,'unknown');
  assert.equal(assess(f).readiness,'review_required');
});
test('owner drift requires review, rather than asserting reservation',()=>{
  const f=fixture(); f.xchain.data.info.owner='different';
  const r=assess(f); assert.equal(r.xchainIdentity.ownerMatchesCounterparty,false);
  assert.equal(r.xchainIdentity.state,'review_required');
  assert.equal(r.readiness,'review_required');
});
test('new issued supply is never added to Counterparty',()=>{
  const f=fixture(); f.xchain.data.supply={current:'1',max:'100'};
  const r=assess(f); assert.equal(r.xchainIdentity.state,'review_required');
  assert.equal(r.authority.supply,'900000000');
  assert.equal(r.xchainIdentity.includeInCounterpartySupply,false);
});
test('unexpected Counterparty identity fails closed',()=>{
  for(const key of ['asset','asset_id','issuer','supply','locked','divisible','owner']){
    const f=fixture(); f.counterparty.data[key]=null;
    const r=assess(f); assert.equal(r.authority.supply,null,key);
    assert.equal(r.xchainIdentity.ownerMatchesCounterparty,null,key);
    assert.equal(r.readiness,'review_required',key);
  }
});
test('metadata drift and XChain tick drift require review',()=>{
  let f=fixture(); f.metadata.data.project='Other';
  assert.equal(assess(f).readiness,'review_required');
  f=fixture(); f.xchain.data.info.tick_id=123;
  assert.equal(assess(f).xchainIdentity.state,'review_required');
});
test('unknown and non-empty XChain registry require review',()=>{
  const f=fixture(); f.xchain.data.registry={};
  assert.equal(assess(f).xchainIdentity.registry,'review_required');
  assert.equal(assess(f).readiness,'review_required');
  delete f.xchain.data.projects;
  assert.equal(assess(f).xchainIdentity.registry,'unknown');
});
test('source outages do not erase authoritative identity or fabricate absence',()=>{
  const f=fixture(); f.xchain=failure;
  const r=assess(f);
  assert.equal(r.authority.supply,'900000000');
  assert.equal(r.xchainIdentity.state,'unknown');
  assert.equal(r.xchainIdentity.registry,'unknown');
  assert.equal(r.errors.xchain,'HTTP 503');
});
test('audit performs only fixed GET requests with redirect rejection',async()=>{
  const f=fixture(), calls=[];
  const result=await audit(async (url, opts)=>{
    calls.push([url,opts.method,opts.redirect]);
    const key=Object.keys(URLS).find(k=>URLS[k]===url);
    return new Response(JSON.stringify(f[key].data),{headers:{'Content-Type':'application/json'}});
  });
  assert.deepEqual(calls.sort(),Object.values(URLS).map(u=>[u,'GET','error']).sort());
  assert.equal(result.readiness,'read_only_baseline_verified');
});
test('HTTP failures and non-JSON never count as empty registry',async()=>{
  const result=await audit(async url=>url===URLS.xchain
    ?new Response('blocked',{status:429}):new Response('<html>',{headers:{'content-type':'text/html'}}));
  assert.equal(result.xchainIdentity.state,'unknown');
  assert.equal(result.authority.state,'unverified');
  assert.equal(result.errors.xchain,'HTTP 429');
  assert.equal(result.errors.counterparty,'non-JSON response');
});
