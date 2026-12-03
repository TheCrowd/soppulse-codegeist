import { Queue } from '@forge/events';
import {
  actionEvaluateDraft,
  actionGenerateDraft,
  actionPublishRevision,
  actionScanDrift,
} from './actions/rovoActions';
import { uiResolverHandler } from './resolvers/uiResolver';
import { runFullDriftScan } from './services/workflowService';

const pipelineQueue = new Queue({ key: 'soppulse-pipeline-queue' });

/**
 * Custom UI Resolver (Confluence Command Center + JSM Issue Panel)
 */
export const uiResolver = uiResolverHandler;

/**
 * Daily Scheduled Trigger -> enqueues async drift scan job to avoid 25s sync timeout
 */
export async function scheduledScan() {
  await pipelineQueue.push({
    body: {
      jobType: 'FULL_DRIFT_SCAN',
      triggeredBy: 'SCHEDULED',
      requestedAt: new Date().toISOString(),
    },
  });
  return { queued: true };
}

/**
 * Async Queue Consumer (up to 300s timeout for multi-ticket LLM drafting & Claim Eval)
 */
export async function pipelineConsumer(event: {
  jobId?: string;
  body?: {
    jobId?: string;
    jobType?: string;
    triggeredBy?: 'SCHEDULED' | 'MANUAL_UI' | 'ROVO_AGENT' | 'MCP_TOOL' | 'JSM_PANEL';
    projectKey?: string;
    spaceKey?: string;
    lookbackDays?: number;
    actor?: string;
  };
}) {
  const body = event?.body ?? {};
  const effectiveJobId = body.jobId ?? event?.jobId ?? `job-${Date.now()}`;
  console.log(`[SOPPulse Queue Consumer] Processing job ${effectiveJobId}:`, body);

  if (body.jobType === 'FULL_DRIFT_SCAN') {
    await runFullDriftScan({
      jobId: effectiveJobId,
      triggeredBy: body.triggeredBy ?? 'SCHEDULED',
      projectKey: body.projectKey,
      spaceKey: body.spaceKey,
      lookbackDays: body.lookbackDays,
      actor: body.actor ?? 'Async Drift Scanner',
    });
  }
}

/**
 * Rovo Agent & MCP Server Actions
 */
export {
  actionScanDrift,
  actionGenerateDraft,
  actionEvaluateDraft,
  actionPublishRevision,
};
