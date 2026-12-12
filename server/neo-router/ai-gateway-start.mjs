import { createNeopassSubjectResolver } from '../neo-platform-api/integration-hub.mjs'
import { createNeoAiGatewayServer } from './ai-gateway-server.mjs'
import { createConversationStore } from './conversation-store.mjs'
import { createProviderTelemetryStore } from './provider-telemetry-store.mjs'
import { createMuseProjectStore } from './muse-project-store.mjs'
import { createNeoRouter } from './router.mjs'
import { providersFromEnv } from './providers.mjs'

const resolveSubject = createNeopassSubjectResolver()

async function resolveTrustedIdentity(req) {
  const subjectId = resolveSubject(req)
  if (!subjectId) return null
  return { authenticated: true, trustBoundary: 'neo-gateway', subjectId }
}

// Durable stores use Firestore and need a GCP project. Without one (a standalone/sovereign
// node on any Linux host) the gateway still serves /health, /api/ai/providers and
// /api/ai/execute; thread, project and handoff endpoints answer 503 *_unavailable and
// provider telemetry stays in memory. Behavior is unchanged when a project is configured.
const gcpProjectId = process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT
const databaseId = process.env.FIRESTORE_DATABASE_ID || '(default)'
const durable = Boolean(gcpProjectId)

const conversationStore = durable ? createConversationStore({ projectId: gcpProjectId, databaseId }) : undefined
const providerTelemetryStore = durable ? createProviderTelemetryStore({ projectId: gcpProjectId, databaseId }) : undefined
const museProjectStore = durable ? createMuseProjectStore({ projectId: gcpProjectId, databaseId }) : undefined
const router = createNeoRouter({
  providers: providersFromEnv(process.env),
  ...(providerTelemetryStore ? { telemetryRecorder: event => providerTelemetryStore.record(event) } : {}),
})

const port = Number(process.env.PORT || process.env.NEO_AI_GATEWAY_PORT || 8080)
const host = process.env.HOST || '0.0.0.0'

createNeoAiGatewayServer({ resolveTrustedIdentity, conversationStore, providerTelemetryStore, museProjectStore, router }).listen(port, host, () => {
  console.log(`neo-ai-gateway listening on ${host}:${port}`)
})
