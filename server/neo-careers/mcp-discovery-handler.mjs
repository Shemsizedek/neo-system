import {callDiscovery,discoveryTools} from './sapien-workforce-preview.mjs'
// Local JSON-RPC handler prototype; no listening socket or OAuth implementation.
// Trusted host must supply a real verifier; never accept identity from RPC params.
export function createDiscoveryHandler({registry,registryForPrincipal,verifyAccessToken,now=Date.now}={}) {
 if(typeof verifyAccessToken!=='function'||(!registry&&typeof registryForPrincipal!=='function')||(registry&&registryForPrincipal))throw new Error('trusted verifier and registry required')
 return async function handle({authorization,body}={}) {
  if(typeof authorization!=='string'||!/^Bearer [^\s]{1,8192}$/.test(authorization))return {status:401}
  let principal
  try{principal=await verifyAccessToken(authorization.slice(7))}catch{return {status:401}}
  if(!principal||typeof principal.subject!=='string'||!principal.subject||principal.audience!=='neo-careers-mcp'||!Number.isFinite(principal.expiresAt)||principal.expiresAt<=now())return {status:401}
  if(!Array.isArray(principal.scopes)||!principal.scopes.includes('careers:discover'))return {status:403}
  if(!body||Array.isArray(body)||body.jsonrpc!=='2.0'||!['string','number'].includes(typeof body.id))return {status:400}
  const reply=(result)=>({status:200,body:{jsonrpc:'2.0',id:body.id,result}})
  const error=(code,message)=>({status:200,body:{jsonrpc:'2.0',id:body.id,error:{code,message}}})
  if(body.method==='tools/list')return reply({tools:structuredClone(discoveryTools)})
  if(body.method!=='tools/call')return error(-32601,'Method not supported in preview')
  try{
   const scopedRegistry=registryForPrincipal?await registryForPrincipal(principal):registry
   const result=await callDiscovery(scopedRegistry,body.params?.name,body.params?.arguments)
   return reply({content:[{type:'text',text:JSON.stringify(result)}]})
  }catch{return error(-32602,'Invalid discovery request')}
 }
}
