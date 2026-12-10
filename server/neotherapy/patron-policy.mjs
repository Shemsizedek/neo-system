// Pure policy prototype. Not an HTTP handler or identity verifier.
export function authorizePatronAction({actor,client,practitioner,action,consent,day}={}) {
  const deny=reason=>({allowed:false,reason});
  if(!actor?.verified || !actor.id || !client?.id) return deny('IDENTITY_REQUIRED');
  if(action==='billing') return deny('BILLING_DISABLED');
  const own=actor.role==='client' && actor.id===client.id;
  const assigned=actor.role==='neotherapist' && actor.id===client.practitionerId;
  const qualified=practitioner?.id===client.practitionerId && practitioner?.apprenticeshipCompleted===true && practitioner?.authorization==='active' && practitioner?.scopeVerified===true;
  if(action==='view') return own || (assigned && qualified) ? {allowed:true} : deny('ACCESS_DENIED');
  if(!['book','record_session','complete'].includes(action)) return deny('UNKNOWN_ACTION');
  if(!qualified) return deny('PRACTITIONER_NOT_QUALIFIED');
  if(action==='book' ? !own : !assigned) return deny('ACCESS_DENIED');
  if(consent?.clientId!==client.id || consent?.status!=='active' || consent?.programId!=='NEO-NPP-001') return deny('CONSENT_REQUIRED');
  if(action==='record_session' && (!Number.isInteger(day)||day<1||day>30)) return deny('INVALID_DAY');
  if(action==='complete' && (!Array.isArray(client.completedDays)||new Set(client.completedDays).size!==30||!Array.from({length:30},(_,i)=>i+1).every(d=>client.completedDays.includes(d)))) return deny('PROGRAM_INCOMPLETE');
  return {allowed:true};
}
