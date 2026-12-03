import { NEO_PARENT_AGENT_IDS } from './scheduler.mjs';

export const NEO_STAGING_NOOP_LANE_ID = 'neo-staging-synthetic-noop';

export function createStagingNoopRegistry() {
  return Object.freeze({
    schemaVersion: 1,
    parentAgents: NEO_PARENT_AGENT_IDS.map(id => ({
      id,
      name: id,
      status: id === 'neo-social-media-agent' || id === 'neosync-temple-agent' || id === 'neo-market-agent' ? 'active' : 'paused',
    })),
    lanes: [{
      id: NEO_STAGING_NOOP_LANE_ID,
      parentId: 'neo-social-media-agent',
      purpose: 'Synthetic staging acceptance only; no publication or external side effects',
      handler: 'synthetic-noop',
      sourceOfTruth: 'synthetic-fixture',
      destinations: ['staging-only'],
      approvalClass: 'A',
      killSwitch: 'NEO_SCHEDULER_STAGING_NOOP_ENABLED',
      auditDestination: 'synthetic-memory-audit',
      status: 'active',
      timeZone: 'UTC',
      cadence: { type: 'cron', expression: '* * * * *' },
      resourceLimits: { timeoutSeconds: 5 },
    }],
  });
}

export function createStagingNoopHandlers({ stagingMode, externalSideEffects = false } = {}) {
  if (stagingMode !== true || externalSideEffects !== false) {
    throw new Error('synthetic_noop_handler_requires_isolated_staging_mode');
  }
  return Object.freeze({
    'synthetic-noop': async ({ lane, parent, authorization, signal }) => {
      if (signal?.aborted) throw new Error('staging_noop_aborted');
      if (lane?.id !== NEO_STAGING_NOOP_LANE_ID || parent?.id !== 'neo-social-media-agent'
        || authorization?.allowed !== true || authorization?.destination !== 'staging-only') {
        throw new Error('synthetic_noop_context_invalid');
      }
      return Object.freeze({
        dryRun: true,
        sideEffects: false,
        laneId: lane.id,
        parentId: parent.id,
        outcome: 'synthetic_noop_completed',
      });
    },
  });
}
