import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderRegistry, mountRegistry } from '../web/registry-panel.mjs';

const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
const ids=['nomniRegistry','registryRefresh','registryCpSupply','registryCpState','registryCpOwner','registryTokenScan','registryXcSupply','registryXcState','registryXcOwner','registryOwners','registryXcProject','registryMetadata','registryStatus'];
const harness=()=>{const nodes=Object.fromEntries(ids.map(id=>[id,{textContent:'',disabled:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){this[k]=fn;}}]));return {nodes,doc:{getElementById:id=>nodes[id]}};};
const baseline=()=>({observedAt:'2026-12-20T04:24:19Z',readiness:'read_only_baseline_verified',
 authority:{state:'verified_expected_identity',supply:'900000000',owner:'same-owner'},
 tokenScanRegistry:{state:'empty'},canonicalMetadata:{state:'expected_project_and_pointer'},
 xchainIdentity:{state:'consistent_with_name_reservation',observedSupply:'0',owner:'same-owner',ownerMatchesCounterparty:true,registry:'empty'}});

test('HTML includes both separate protocol records and no transaction form in panel',()=>{
 for(const id of ids)assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert.match(html,/type="module" src="\.\/registry-panel\.mjs"/);
 const section=html.slice(html.indexOf('id="nomniRegistry"'),html.indexOf('id="crownAssetMedia"'));
 assert.doesNotMatch(section,/<form\b|type="submit"/);
});
test('displays separate authoritative and reserved zero supply with registry distinction',()=>{
 const {doc,nodes}=harness();renderRegistry(doc,baseline());
 assert.equal(nodes.registryCpSupply.textContent,'900,000,000');
 assert.equal(nodes.registryXcSupply.textContent,'0');
 assert.match(nodes.registryTokenScan.textContent,/No project reported/);
 assert.match(nodes.registryXcState.textContent,/name reservation/);
 assert.match(nodes.registryOwners.textContent,/match/);
});
test('unknown data clears all previous displayed supplies and owner comparison',()=>{
 const {doc,nodes}=harness();renderRegistry(doc,baseline());renderRegistry(doc,null);
 assert.equal(nodes.registryCpSupply.textContent,'Unavailable');
 assert.equal(nodes.registryXcSupply.textContent,'Unavailable');
 assert.match(nodes.registryTokenScan.textContent,/unverified/);
 assert.match(nodes.registryOwners.textContent,/unavailable/);
});
test('reported project explicitly does not assert visible badge',()=>{
 const {doc,nodes}=harness(),r=baseline();r.tokenScanRegistry.state='reported_exact_project';
 r.xchainIdentity.ownerMatchesCounterparty=false;r.xchainIdentity.state='review_required';
 renderRegistry(doc,r);assert.match(nodes.registryTokenScan.textContent,/visible badge not verified/);
 assert.match(nodes.registryOwners.textContent,/differ/);
});
test('mount refreshes via injected read-only audit, resets busy state on failure',async()=>{
 const {doc,nodes}=harness();let count=0;
 await mountRegistry(doc,async()=>{if(++count===1)return baseline();throw Error('offline');});
 assert.equal(nodes.registryCpSupply.textContent,'900,000,000');
 await nodes.registryRefresh.click();
 assert.equal(count,2);assert.equal(nodes.registryCpSupply.textContent,'Unavailable');
 assert.equal(nodes.nomniRegistry.attrs['aria-busy'],'false');assert.equal(nodes.registryRefresh.disabled,false);
});
