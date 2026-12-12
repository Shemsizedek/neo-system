import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createNeoAiGatewayServer } from './ai-gateway-server.mjs'

async function request(server, path, options = {}) {
  const address = server.address()
  return fetch(`http://127.0.0.1:${address.port}${path}`, options)
}

async function withServer(factory, fn) {
  const server = factory()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try { await fn(server) } finally { server.close(); await once(server, 'close') }
}

const router = {
  health() {
    return { ok: true, configured: ['gemini'], providers: [{ id: 'gemini', configured: true }], capabilities: ['frontend'] }
  },
  async execute(mission, { approved }) {
    if (mission.actions.includes('publish') && !approved) return { status: 'awaiting_approval', missionId: mission.missionId }
    return {
      status: 'completed',
      route: mission.capability === 'personalization' ? 'meta-muse' : 'gemini',
      missionId: mission.missionId,
      result: { text: mission.objective, perspectiveContext: mission.perspectiveContext, previousResponseId: mission.previousResponseId },
    }
  },
}

const trusted = async () => ({ authenticated: true, trustBoundary: 'neo-gateway', subjectId: 'neo-user-1' })

test('health is public and exposes readiness without secrets', async () => {
  await withServer(() => createNeoAiGatewayServer({ router }), async (server) => {
    const response = await request(server, '/health')
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.service, 'neo-ai-gateway')
    assert.deepEqual(body.router.configured, ['gemini'])
  })
})

test('provider inventory requires trusted NEO Gateway identity', async () => {
  await withServer(() => createNeoAiGatewayServer({ router }), async (server) => {
    assert.equal((await request(server, '/api/ai/providers')).status, 401)
  })

  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/providers')
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.subjectId, 'neo-user-1')
  })
})

test('execute normalizes a provider-neutral mission and preserves approval gates', async () => {
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objective: 'Enhance the dashboard', capability: 'frontend' }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.status, 'completed')
    assert.equal(body.route, 'gemini')
  })

  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objective: 'Publish change', capability: 'frontend', actions: ['publish'] }),
    })
    assert.equal(response.status, 202)
    assert.equal((await response.json()).status, 'awaiting_approval')
  })
})

test('DeepSeek gateway requires server-side approval and strips inherited context', async () => {
  const captured = []
  const deepseekRouter = {
    health: () => ({ ok: true, configured: ['deepseek'], providers: [{ id: 'deepseek', configured: true }], capabilities: ['deepseek-advisory'] }),
    async execute(mission) {
      captured.push(structuredClone(mission))
      return { status: 'completed', route: 'deepseek', result: { text: 'advisory only' } }
    },
  }
  const requestBody = {
    objective: 'Review this public fixture',
    capability: 'deepseek-advisory',
    dataClassification: 'public',
    externalTransmissionApproved: true,
    system: 'CLIENT-SUPPLIED SYSTEM INSTRUCTIONS',
    perspectiveContext: 'CLIENT-SUPPLIED INTERNAL CONTEXT',
    previousResponseId: 'provider-state-id',
    threadId: 'internal-thread',
    knowledgeAttachments: ['internal-record-1'],
    autoKnowledge: true,
  }

  await withServer(() => createNeoAiGatewayServer({ router: deepseekRouter, resolveTrustedIdentity: trusted }), async server => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(requestBody),
    })
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error, 'deepseek_external_transmission_not_approved')
    assert.equal(captured.length, 0)
  })

  await withServer(() => createNeoAiGatewayServer({
    router: deepseekRouter,
    resolveTrustedIdentity: trusted,
    resolveDeepSeekAuthorization: async ({ identity, subjectId, objective }) => {
      assert.equal(identity.subjectId, 'neo-user-1')
      assert.equal(subjectId, 'neo-user-1')
      assert.equal(objective, requestBody.objective)
      return { approved: true, dataClassification: 'public' }
    },
  }), async server => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(requestBody),
    })
    assert.equal(response.status, 200)
    assert.equal(captured.length, 1)
    const mission = captured[0]
    assert.equal(mission.dataClassification, 'public')
    assert.equal(mission.externalTransmissionApproved, true)
    assert.equal(mission.metadata.subjectId, 'neo-user-1')
    assert.equal(mission.system, undefined)
    assert.equal(mission.perspectiveContext, undefined)
    assert.equal(mission.previousResponseId, undefined)
    assert.equal(mission.threadId, undefined)
    assert.deepEqual(mission.knowledgeAttachments, [])
    assert.equal(mission.autoKnowledge, false)
  })
})

test('execute forwards perspectiveContext for personalized Muse missions', async () => {
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        objective: 'Generate a NEO Society campaign concept',
        capability: 'personalization',
        perspectiveContext: 'Use the NEO perspective and preserve provenance.',
        previousResponseId: 'resp_previous_neo',
      }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.route, 'meta-muse')
    assert.match(body.result.perspectiveContext, /^Use the NEO perspective and preserve provenance\./)
    assert.match(body.result.perspectiveContext, /NEO KNOWLEDGE CONTEXT/)
    assert.equal(body.result.previousResponseId, 'resp_previous_neo')
  })
})

test('execute rejects malformed mission requests', async () => {
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ capability: 'frontend' }),
    })
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error, 'mission_fields_required')
  })
})


test('persistent thread APIs create, resume, rename, and append Muse turns', async () => {
  const rows = new Map()
  const store = {
    async createThread({ subjectId, title, capability }) {
      const thread = { id:'thread-1', subjectId, title, capability, lastResponseId:null, messages:[] }
      rows.set(thread.id, thread); return structuredClone(thread)
    },
    async listThreads({ subjectId }) { return [...rows.values()].filter(t=>t.subjectId===subjectId).map(t=>structuredClone(t)) },
    async getThread({ subjectId, threadId }) {
      const t=rows.get(threadId); if(!t)return null; if(t.subjectId!==subjectId)throw new Error('thread_forbidden'); return structuredClone(t)
    },
    async updateThread({ subjectId, threadId, title, pinned, archived }) {
      const t=await this.getThread({subjectId,threadId}); if(!t)return null;
      if(title!==undefined)t.title=title;if(typeof pinned==='boolean')t.pinned=pinned;if(typeof archived==='boolean')t.archived=archived;rows.set(threadId,t);return structuredClone(t)
    },
    async deleteThread({subjectId,threadId}){const t=await this.getThread({subjectId,threadId});if(!t)return false;rows.delete(threadId);return true},
    async appendTurn({ subjectId, threadId, objective, result }) {
      const t=await this.getThread({subjectId,threadId}); t.lastResponseId=result.responseId||'resp-thread'; t.messages.push({role:'user',text:objective},{role:'assistant',text:result.text,responseId:t.lastResponseId}); rows.set(threadId,t); return structuredClone(t)
    },
  }
  const threadRouter = {
    ...router,
    async execute(mission) {
      return { status:'completed', route:'meta-muse', missionId:mission.missionId, result:{ provider:'meta-muse', text:'thread answer', responseId:mission.previousResponseId ? 'resp-2' : 'resp-1' } }
    },
  }
  await withServer(() => createNeoAiGatewayServer({ router:threadRouter, resolveTrustedIdentity:trusted, conversationStore:store }), async server => {
    let response=await request(server,'/api/ai/threads',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Temple Thread',capability:'personalization'})})
    assert.equal(response.status,201)
    response=await request(server,'/api/ai/execute',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({threadId:'thread-1',objective:'First turn',capability:'personalization'})})
    assert.equal(response.status,200)
    response=await request(server,'/api/ai/threads/thread-1')
    const loaded=await response.json()
    assert.equal(loaded.thread.lastResponseId,'resp-1')
    assert.equal(loaded.thread.messages.length,2)
    response=await request(server,'/api/ai/threads/thread-1',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Renamed',pinned:true,archived:true})})
    const patched=await response.json(); assert.equal(patched.thread.title,'Renamed'); assert.equal(patched.thread.pinned,true); assert.equal(patched.thread.archived,true)
    response=await request(server,'/api/ai/threads/thread-1/export'); const exported=await response.json(); assert.equal(exported.exportVersion,'neo-conversation-v1'); assert.equal(exported.thread.messages.length,2)
    response=await request(server,'/api/ai/threads'); assert.equal((await response.json()).threads.length,1)
    response=await request(server,'/api/ai/threads/thread-1',{method:'DELETE'}); assert.equal((await response.json()).deleted,true)
    assert.equal((await request(server,'/api/ai/threads/thread-1')).status,404)
  })
})

test('durable telemetry is overlaid on authenticated provider inventory', async () => {
  const providerTelemetryStore={async snapshot(ids){return Object.fromEntries(ids.map(id=>[id,{id,attempts:9,successes:8,failures:1}]))}}
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted, providerTelemetryStore }), async server => {
    const response=await request(server,'/api/ai/providers'); assert.equal(response.status,200);
    const body=await response.json(); assert.equal(body.telemetryPersistence,'firestore'); assert.equal(body.providers[0].durableTelemetry.successes,8);
  })
})


test('returns explicit NEO knowledge provenance for personalized missions', async () => {
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async server => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type':'application/json' },
      body: JSON.stringify({ objective:'Explain Noology in the NEO context', capability:'personalization' }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.ok(body.knowledge)
    assert.equal(body.knowledge.algo.missionId, body.missionId)
    assert.ok(Array.isArray(body.knowledge.provenance))
  })
})


test('imports Muse handoffs into a fresh governed thread without response-id linkage', async () => {
  const rows=new Map()
  const store={
    async createThread({subjectId,title,capability,handoffs,handoffContext}){
      const thread={id:'handoff-1',subjectId,title,capability,lastResponseId:null,handoffs,handoffContext,messages:handoffContext?[{role:'external',text:handoffContext,provider:'Meta Muse'}]:[]}
      rows.set(thread.id,thread); return structuredClone(thread)
    },
    async getThread({subjectId,threadId}){const t=rows.get(threadId);if(!t)return null;if(t.subjectId!==subjectId)throw new Error('thread_forbidden');return structuredClone(t)},
    async listThreads(){return [...rows.values()].map(t=>structuredClone(t))},
    async appendTurn(){},
  }
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted, conversationStore: store }), async server => {
    let response=await request(server,'/api/ai/handoffs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Muse import',sourceType:'muse-app-copy',content:'Copied Muse result'})})
    assert.equal(response.status,201)
    const imported=await response.json()
    assert.equal(imported.thread.lastResponseId,null)
    assert.equal(imported.provenance.sessionLinkage,'content-handoff-only')
    assert.match(imported.provenance.contentHash,/^sha256:/)
    assert.equal(imported.thread.messages[0].role,'external')
    response=await request(server,'/api/ai/execute',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({threadId:'handoff-1',objective:'Continue under NEO governance',capability:'personalization'})})
    assert.equal(response.status,200)
    const body=await response.json()
    assert.match(body.result.perspectiveContext,/EXTERNAL MUSE HANDOFF CONTEXT/)
    assert.match(body.result.perspectiveContext,/Copied Muse result/)
    assert.equal(body.result.previousResponseId,undefined)
  })
})


test('returns a safe copy-ready NEO to Muse brief', async () => {
  const store={
    async getThread(){return {id:'thread-brief',subjectId:'neo-user-1',title:'Project Alpha',lastResponseId:'resp-private',knowledgeAttachments:[],handoffs:[],messages:[{role:'user',text:'Prepare the next phase'},{role:'assistant',provider:'meta-muse',text:'Draft complete'}]}}
  }
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted, conversationStore: store }), async server => {
    const response=await request(server,'/api/ai/threads/thread-brief/muse-brief')
    assert.equal(response.status,200)
    const body=await response.json()
    assert.match(body.brief,/NEO → MUSE HANDOFF BRIEF/)
    assert.match(body.brief,/Prepare the next phase/)
    assert.equal(body.sessionLinkage,'new-muse-app-conversation')
    assert.doesNotMatch(body.brief,/resp-private/)
  })
})


test('project transfer APIs preserve round-trip lineage', async () => {
  const projects=new Map(), transfers=[]
  const store={
    async createProject({subjectId,name}){const p={id:'p1',subjectId,name,transferCount:0};projects.set(p.id,p);return p},
    async listProjects(){return [...projects.values()]},
    async listTransfers(){return [...transfers].reverse()},
    compareTransfers(a,b){return {changed:!!b && a.contentHash!==b.contentHash,summary:b?'Compared':'First recorded transfer in this project.'}},
    async recordTransfer({subjectId,projectId,direction,threadId,content,summary,source}){const e={id:'e'+(transfers.length+1),subjectId,projectId,direction,threadId,summary,source,contentHash:'h:'+content,createdAt:String(transfers.length+1),previousTransferId:transfers.at(-1)?.id??null};transfers.push(e);return e}
  }
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted, museProjectStore: store }), async server => {
    let r=await request(server,'/api/ai/projects',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Round Trip'})}); assert.equal(r.status,201)
    r=await request(server,'/api/ai/projects/p1/transfers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({direction:'muse-to-neo',threadId:'t1',content:'alpha',summary:'in',source:'Muse'})}); assert.equal(r.status,201)
    r=await request(server,'/api/ai/projects/p1/transfers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({direction:'neo-to-muse',threadId:'t1',content:'beta',summary:'out',source:'NEOsync'})}); const body=await r.json(); assert.equal(body.comparison.changed,true)
    r=await request(server,'/api/ai/projects/p1/transfers'); const hist=await r.json(); assert.equal(hist.transfers.length,2); assert.equal(hist.transfers[0].previousTransferId,'e1')
  })
})

test('execute returns the NEO response envelope and never exposes the raw provider body', async () => {
  const providerRouter = {
    health() { return { ok: true, configured: ['openai'], providers: [{ id: 'openai', configured: true }], capabilities: ['reasoning'] } },
    async execute(mission) {
      return {
        status: 'completed',
        route: 'openai',
        missionId: mission.missionId,
        failures: [{ provider: 'anthropic', message: 'Provider request failed (503)' }],
        result: { provider: 'openai', model: 'gpt-5', text: 'envelope answer', responseId: 'resp_env', raw: { id: 'provider-internal-body', usage: { input_tokens: 21, output_tokens: 9 } } },
      }
    },
  }

  await withServer(() => createNeoAiGatewayServer({ router: providerRouter, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objective: 'Reason about the ledger', capability: 'reasoning' }),
    })
    assert.equal(response.status, 200)
    const text = await response.text()
    assert.equal(text.includes('provider-internal-body'), false, 'raw provider body must not reach the client')

    const body = JSON.parse(text)
    assert.equal(body.result.text, 'envelope answer')
    assert.equal(body.result.responseId, 'resp_env')
    assert.equal('raw' in body.result, false)
    assert.equal(body.envelope.version, 'neo-ai-response-v1')
    assert.match(body.envelope.requestId, /^NEO-REQ-[0-9a-f-]{36}$/)
    assert.equal(typeof body.envelope.latencyMs, 'number')
    assert.deepEqual(body.envelope.usage, { inputTokens: 21, outputTokens: 9, totalTokens: 30 })
    assert.equal(body.envelope.provenance.provider, 'openai')
    assert.equal(body.envelope.provenance.fallbackUsed, true)
    assert.deepEqual(body.envelope.provenance.failedProviders, ['anthropic'])
  })
})

test('approval-gated execute responses also carry a request id for auditing', async () => {
  await withServer(() => createNeoAiGatewayServer({ router, resolveTrustedIdentity: trusted }), async (server) => {
    const response = await request(server, '/api/ai/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objective: 'Publish change', capability: 'frontend', actions: ['publish'] }),
    })
    assert.equal(response.status, 202)
    const body = await response.json()
    assert.equal(body.status, 'awaiting_approval')
    assert.match(body.envelope.requestId, /^NEO-REQ-/)
    assert.equal('usage' in body.envelope, false)
  })
})
