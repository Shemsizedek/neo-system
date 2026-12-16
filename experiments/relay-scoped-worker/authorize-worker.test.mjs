import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelayStagingPolicy} from './authorize-worker.mjs';
const now=100000, issuer='https://issuer.test';
const key='a'.repeat(64);
const input={authorization:'Bearer staging-fixture-token',job:'synthetic-1',operation:'claim',verifiedWorkerFingerprint:key};
const active={active:true,workerKeySha256:key,actions:['claim','submit']};
const claims={iss:issuer,aud:'neo-relay-staging',token_use:'relay-staging-worker',sub:'worker-a',job_id:'synthetic-1',worker_key_sha256:key,iat:now-4,exp:now+20,actions:['claim','submit']};
function policy(patch={},grant=active,opts={}){
 return createRelayStagingPolicy({enabled:true,issuer,now:()=>now*1000,verifyToken:async()=>({...claims,...patch}),getGrant:async()=>grant,...opts});
}
test('requires explicit staging and a trusted verifier',()=>{
 assert.throws(()=>policy({},active,{enabled:false}),/staging_configuration/);
 assert.throws(()=>policy({},active,{verifyToken:null}),/staging_configuration/);
});
test('one bound job and an allowed worker operation',async()=>{
 assert.deepEqual(await policy()(input),{allowed:true,subject:'worker-a',job:'synthetic-1',operation:'claim',expiresAt:now+20});
});
for(const [name,c] of Object.entries({
 'wrong issuer':{iss:'https://wrong.test'},'wrong audience':{aud:'neo-oracle'},
 'browser token':{token_use:'browser'},'another job':{job_id:'synthetic-2'},
 'different worker key':{worker_key_sha256:'b'.repeat(64)},'expired token':{exp:now},
 'too-long validity':{exp:now+121},'future token':{iat:now+1},'not-yet-valid token':{nbf:now+1},
 'missing action':{actions:['submit']}, 'attempted verifier privilege':{actions:['claim','verify']}
}))test('rejects '+name,async()=>assert.equal((await policy(c)(input)).allowed,false));
test('revoked grant is denied even with a current token',async()=>{
 assert.equal((await policy({},{...active,active:false})(input)).allowed,false);
});
test('rejects missing auth and denies verifier operation',async()=>{
 assert.equal((await policy()({...input,authorization:''})).allowed,false);
 assert.equal((await policy()({...input,operation:'verify'})).allowed,false);
});
test('fails closed when the identity provider fails',async()=>{
 assert.equal((await policy({},active,{verifyToken:async()=>{throw Error('unavailable');}})(input)).allowed,false);
});
