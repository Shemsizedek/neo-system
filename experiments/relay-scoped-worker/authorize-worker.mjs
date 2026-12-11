// Staging policy only. Signature verification must be provided by the approved
// issuer/verifier; this module never interprets an unverified JWT.
const audience='neo-relay-staging';
const tokenUse='relay-staging-worker';
const allowed=new Set(['claim','heartbeat','submit']);
const fingerprint=/^[0-9a-f]{64}$/;
const jobId=/^[A-Za-z0-9_-]{1,96}$/;
const caller=/^[A-Za-z0-9:._-]{1,160}$/;
const proofToken=/^Bearer ([A-Za-z0-9._~-]{16,8192})$/;
const deny=(reason)=>({allowed:false,reason});
export function createRelayStagingPolicy({enabled, issuer, verifyToken, getGrant, now=Date.now}={}){
  if(enabled!==true||typeof verifyToken!=='function'||typeof getGrant!=='function'||
    typeof issuer!=='string'||new URL(issuer).protocol!=='https:')throw Error('private_staging_configuration_required');
  return async function authorize({authorization, job, operation, verifiedWorkerFingerprint}={}){
    if(!jobId.test(job??'')||!allowed.has(operation)||
       !fingerprint.test(verifiedWorkerFingerprint??''))return deny('invalid_scope');
    // This fingerprint is an output of the existing signed request verifier,
    // never a value taken directly from an inbound header.
    const match=typeof authorization==='string'&&proofToken.exec(authorization);
    if(!match)return deny('authentication_required');
    try{
      const c=await verifyToken(match[1]);
      const t=Math.floor(now()/1000);
      if(!c||c.iss!==issuer||c.aud!==audience||c.token_use!==tokenUse||
        typeof c.sub!=='string'||!caller.test(c.sub)||c.job_id!==job||
        c.worker_key_sha256!==verifiedWorkerFingerprint||
        !Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||
        c.iat>t||c.exp<=t||c.exp<=c.iat||c.exp-c.iat>120||
        (c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>t))||
        !Array.isArray(c.actions)||!c.actions.every(x=>allowed.has(x))||
        !c.actions.includes(operation))return deny('invalid_grant');
      const g=await getGrant({subject:c.sub,job});
      if(!g||g.active!==true||g.workerKeySha256!==verifiedWorkerFingerprint||
        !Array.isArray(g.actions)||!g.actions.includes(operation))return deny('inactive_grant');
      return {allowed:true,subject:c.sub,job,operation,expiresAt:c.exp};
    }catch{return deny('verification_unavailable');}
  };
}
