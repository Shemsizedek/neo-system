import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeService } from './neopass-service-registry.mjs';
const fixture = () => ({principal:{subject:'fixture',tenant:'test',verified:true,active:true},grant:{subject:'fixture',tenant:'test',service:'neo-relay',scope:'relay:receipt:read',status:'active',notBeforeMs:100,expiresMs:200},service:'neo-relay',scope:'relay:receipt:read',tenant:'test',now:150});
test('explicit matching grant',()=>assert.equal(authorizeService(fixture()),true));
for (const [name,mutate] of [
 ['missing grant',x=>delete x.grant],['unverified',x=>x.principal.verified=false],
 ['inactive',x=>x.principal.active=false],['cross tenant',x=>x.grant.tenant='other'],
 ['wrong subject',x=>x.grant.subject='other'],['wrong audience',x=>x.grant.service='neo-server'],
 ['write scope',x=>x.scope='relay:receipt:write'],['expired',x=>x.now=200],
 ['not yet valid',x=>x.now=99],['revoked',x=>x.grant.status='revoked'],
 ['unknown service',x=>x.service='constructor'],['invalid expiry',x=>x.grant.expiresMs=NaN]
]) test(name,()=>{const x=fixture();mutate(x);assert.equal(authorizeService(x),false);});
