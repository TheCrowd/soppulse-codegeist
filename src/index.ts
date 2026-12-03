import { Queue } from '@forge/events';
import {
  actionEvaluateDraft,
  actionGenerateDraft,
  actionPublishRevision,
  actionScanDrift,
} from './actions/rovoActions';
import { uiResolverHandler } from './resolvers/uiResolver';
import {
  handleIssueResolvedDriftCheck,
  isResolvedStatusTransition,
  runFullDriftScan,
} from './services/workflowService';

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
 * Event-Driven Trigger (`avi:jira:updated:issue`):
 * Immediately checks for SOP drift the moment a JSM ticket transitions to Resolved/Done.
 */
export async function onIssueUpdated(event: {
  issue?: {
    key?: string;
    fields?: {
      project?: { key?: string };
      status?: { name?: string; statusCategory?: { key?: string } };
    };
  };
  changelog?: {
    items?: Array<{ field?: string; fromString?: string; toString?: string }>;
  };
}) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return { skipped: true, reason: 'Missing issue key' };

  const transitionedToDone = isResolvedStatusTransition({
    changelogItems: event?.changelog?.items,
    statusName: event?.issue?.fields?.status?.name,
    statusCategoryKey: event?.issue?.fields?.status?.statusCategory?.key,
  });

  if (!transitionedToDone) {
    return { skipped: true, reason: 'Not a transition to Resolved/Done' };
  }

  const projectKey = event?.issue?.fields?.project?.key ?? issueKey.split('-')[0];

  try {
    await pipelineQueue.push({
      body: {
        jobType: 'ISSUE_RESOLVED_CHECK',
        triggeredBy: 'ISSUE_RESOLVED_TRIGGER',
        issueKey,
        projectKey,
        requestedAt: new Date().toISOString(),
      },
    });
    return { queued: true, issueKey };
  } catch {
    return await handleIssueResolvedDriftCheck({ issueKey, projectKey });
  }
}

/**
 * Async Queue Consumer (up to 300s timeout for multi-ticket LLM drafting & Claim Eval)
 */
export async function pipelineConsumer(event: {
  jobId?: string;
  body?: {
    jobId?: string;
    jobType?: string;
    triggeredBy?:
      | 'SCHEDULED'
      | 'MANUAL_UI'
      | 'ROVO_AGENT'
      | 'MCP_TOOL'
      | 'JSM_PANEL'
      | 'ISSUE_RESOLVED_TRIGGER';
    projectKey?: string;
    spaceKey?: string;
    lookbackDays?: number;
    issueKey?: string;
    actor?: string;
  };
}) {
  const body = event?.body ?? {};
  const effectiveJobId = body.jobId ?? event?.jobId ?? `job-${Date.now()}`;
  console.log(`[SOPPulse Queue Consumer] Processing job ${effectiveJobId}:`, body);

  if (body.jobType === 'ISSUE_RESOLVED_CHECK' && body.issueKey) {
    await handleIssueResolvedDriftCheck({
      issueKey: body.issueKey,
      projectKey: body.projectKey,
    });
    return;
  }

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
