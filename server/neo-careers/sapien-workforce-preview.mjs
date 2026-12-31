import { createCareerTask } from './contracts.mjs'
const idPattern=/^[A-Za-z0-9_-]{1,80}$/
const modes=['remote','local','hybrid']
const actors=['human','ai-service']
const validId=x=>typeof x==='string'&&idPattern.test(x)
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max
// Synthetic-only registry. No network, identity, hiring or payment side effects.
export function createWorkforcePreview({reviewEmployerEvidence}={}) {
 const employers=new Map(), opportunities=new Map(), proposals=new Map()
 return Object.freeze({
  async reviewEmployer({id,evidenceRef,reviewerId}) {
   if(![id,reviewerId,evidenceRef].every(validId)||id===reviewerId)throw new Error('invalid independent review')
   if(typeof reviewEmployerEvidence!=='function'||await reviewEmployerEvidence({id,evidenceRef,reviewerId})!==true)throw new Error('review evidence not accepted')
   employers.set(id,Object.freeze({id,status:'synthetic-review-approved'}))
   return employers.get(id)
  },
  importExample(input) {
   const {source,sourceId,mode,actor,location}=input
   if(source!=='synthetic'||!validId(sourceId)||!modes.includes(mode)||!actors.includes(actor)||!text(location,120))throw new Error('synthetic provenance required')
   const task=createCareerTask(input)
   if(!employers.has(task.employerId))throw new Error('employer review required')
   if(actor==='ai-service'&&task.kind!=='contract')throw new Error('AI service requires contract')
   if(opportunities.has(task.id)||[...opportunities.values()].some(x=>x.sourceId===sourceId))throw new Error('duplicate opportunity')
   const record=Object.freeze({id:task.id,title:task.title,description:task.description,kind:task.kind,mode,actor,location,source,sourceId,employerId:task.employerId,example:true,workAuthorized:false})
   opportunities.set(task.id,record);return record
  },
  search({query='',mode,actor,location,limit=20}={}) {
   if(typeof query!=='string'||query.length>200||mode!==undefined&&!modes.includes(mode)||actor!==undefined&&!actors.includes(actor)||location!==undefined&&!text(location,120)||!Number.isInteger(limit)||limit<1||limit>50)throw new Error('invalid filters')
   return [...opportunities.values()].filter(x=>(!mode||x.mode===mode)&&(!actor||x.actor===actor)&&(!location||x.location.toLowerCase()===location.toLowerCase())&&(x.title+' '+x.description).toLowerCase().includes(query.toLowerCase())).slice(0,limit)
  },
  get(id){return opportunities.get(id)??null},
  propose({id,opportunityId,principalId,actor}) {
   if(![id,opportunityId,principalId].every(validId)||proposals.has(id))throw new Error('invalid or duplicate proposal')
   const job=opportunities.get(opportunityId)
   if(!job||job.actor!==actor)throw new Error('actor mismatch or unknown opportunity')
   const p=Object.freeze({id,opportunityId,principalId,actor,state:'synthetic-review-required',workAuthorized:false,spendingAuthorized:false})
   proposals.set(id,p);return p
  }
 })
}
// Transport-neutral MCP tool contract, not a registered MCP server.
export const discoveryTools=Object.freeze([
 {name:'search_opportunities',description:'Search synthetic examples only',inputSchema:{type:'object',additionalProperties:false,properties:{query:{type:'string',maxLength:200},mode:{enum:modes},actor:{enum:actors},location:{type:'string',maxLength:120},limit:{type:'integer',minimum:1,maximum:50}}}},
 {name:'get_opportunity',description:'Read a synthetic example',inputSchema:{type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'}}}}
])
export function callDiscovery(registry,name,args={}) {
 if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('invalid arguments')
 const tool=discoveryTools.find(x=>x.name===name)
 if(!tool||Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))throw new Error('unsupported tool or argument')
 if(name==='search_opportunities')return registry.search(args)
 if(!validId(args.id))throw new Error('invalid id')
 return registry.get(args.id)
}
