// G053: SQL projection wiring for the existing G050 review-only JSON-RPC handler.
// No network, database credentials, live NEOPass or automatic connection provisioning.
import { createDiscoveryHandler } from './mcp-discovery-handler.mjs'

const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
const validText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const QUERY = 'SELECT * FROM neo_careers.sapien_discover($1,$2,$3,$4,$5,$6,$7,$8)'

export function createPersistentSapienDiscovery({ verifyAccessToken, openBoundConnection, now = Date.now } = {}) {
  if (typeof openBoundConnection !== 'function') throw new Error('trusted database connector required')
  return createDiscoveryHandler({
    verifyAccessToken, now,
    registryForPrincipal(principal) {
      // The trusted verifier must independently resolve tenant membership. Never
      // derive these values from RPC params or let the client select a database role.
      if (principal.synthetic !== true || !id(principal.subject) || !id(principal.tenantId))
        throw new Error('synthetic tenant identity required')
      const binding = Object.freeze({ tenantId: principal.tenantId, subjectId: principal.subject })
      const expiry = principal.expiresAt
      async function read({query='',mode=null,actor=null,location=null,limit=20,orderId=null}={}) {
        if (typeof query!=='string'||query.length>200 ||
            mode!==null&&!['local','remote','hybrid'].includes(mode) ||
            actor!==null&&!['human','ai-service'].includes(actor) ||
            location!==null&&!validText(location,120) ||
            !Number.isInteger(limit)||limit<1||limit>50 ||
            orderId!==null&&!id(orderId)) throw new Error('invalid filters')
        if (expiry <= now()) throw new Error('authorization expired')
        // Factory contract: open a dedicated, independently authenticated SQL
        // login for this binding, read committed, no client SQL or shared role.
        const connection = await openBoundConnection(binding)
        if (!connection || typeof connection.release!=='function') throw new Error('invalid database connection')
        try {
          if(typeof connection.query!=='function'||expiry<=now()) throw new Error('invalid or expired connection')
          // SQL function independently compares expected tenant and principal to
          // its protected session_user mapping. Wrong-pool checkout fails closed.
          const result=await connection.query(QUERY,[binding.tenantId,binding.subjectId,query,mode,actor,location,limit,orderId])
          if (expiry<=now()||!Array.isArray(result?.rows)||result.rows.length>limit) throw new Error('invalid projection')
          return result.rows.map(row=>{
            if (!id(row.id)||!validText(row.title,140)||!validText(row.description,4000)||
                !validText(row.location,120)||!['employment','contract'].includes(row.kind)||
                !['human','ai-service'].includes(row.actor)||!['local','remote','hybrid'].includes(row.mode)||
                (row.actor==='ai-service'&&(row.kind!=='contract'||row.mode!=='remote'))||
                row.source!=='sapien-synthetic'||row.example!==true||row.publishable!==false||
                row.workAuthorized!==false||row.spendingAuthorized!==false||
                (orderId!==null&&row.id!==orderId)) throw new Error('invalid synthetic projection')
            const {id:rowId,title,description,kind,actor,mode,location,source}=row
            return {id:rowId,title,description,kind,actor,mode,location,source,example:true,publishable:false,
              workAuthorized:false,spendingAuthorized:false}
          })
        } finally { await connection.release() }
      }
      return Object.freeze({
        search: ({query,mode,actor,location,limit}={})=>read({query,mode,actor,location,limit}),
        get: async orderId=>(await read({orderId,limit:1}))[0]??null
      })
    }
  })
}
