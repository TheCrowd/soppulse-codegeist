import { Queue } from '@forge/events';
import Resolver from '@forge/resolver';
import { computeSectionDiff } from '../services/diffService';
import { evaluateSopDraftFaithfulness } from '../services/evalService';
import {
  getAuthenticatedAtlassianUser,
  verifyUserCanAdministerConfig,
} from '../services/jsmService';
import {
  approveAndPublishProposal,
  generateProposalForTarget,
  getDashboardSnapshot,
  getIssueDriftContext,
  reEvaluateProposal,
  rejectProposal,
  runFullDriftScan,
  updateProposalSectionText,
} from '../services/workflowService';
import {
  appendAuditEntry,
  getActiveScanJob,
  getConfig,
  getProposalById,
  saveActiveScanJob,
  saveConfig,
  saveRuntimeEnvId,
} from '../storage/proposalStore';
import type { ActiveScanJob, AppConfig } from '../types/domain';

const resolver = new Resolver();
const pipelineQueue = new Queue({ key: 'soppulse-pipeline-queue' });

export async function authorizeConfigUpdate(params: {
  accountId?: string;
  projectKey?: string;
  permissionVerifier?: typeof verifyUserCanAdministerConfig;
}): Promise<void> {
  if (!params.accountId?.trim()) {
    throw new Error('Unauthorized: Authenticated Atlassian user context required to modify SOPPulse configuration.');
  }
  const verify = params.permissionVerifier ?? verifyUserCanAdministerConfig;
  const check = await verify(params.projectKey);
  if (!check.allowed) {
    throw new Error(`Forbidden: ${check.reason ?? 'Administrator permission required to modify SOPPulse configuration.'}`);
  }
}

function extractEnvironmentIdFromContext(context: unknown): string | null {
  const ctx = (context ?? {}) as { environmentId?: string; localId?: string };
  if (ctx.environmentId && /^[0-9a-f-]{36}$/i.test(ctx.environmentId)) {
    return ctx.environmentId;
  }
  const match = ctx.localId?.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return match ? match[1] : null;
}

resolver.define('getDashboard', async (req) => {
  const envId = extractEnvironmentIdFromContext(req.context);
  if (envId) {
    await saveRuntimeEnvId(envId);
  }
  try {
    return await getDashboardSnapshot();
  } catch (err) {
    const config = await getConfig();
    return {
      setupRequired: true,
      errorMessage: err instanceof Error ? err.message : String(err),
      config,
      proposals: [],
      clusters: [],
      sops: [],
      recentRuns: [],
      auditLog: [],
      metrics: {
        activeDriftAlerts: 0,
        publishedHeals: 0,
        meanFaithfulnessScore: 100,
        incidentsAnalyzed: 0,
        estimatedHoursSaved: 0,
      },
      dataSource: 'LIVE_ATLASSIAN' as const,
    };
  }
});

/**
 * Enqueues a full drift scan onto Forge Async Events (@forge/events) with up to 300s worker timeout.
 */
resolver.define('startAsyncScan', async (req) => {
  const payload = (req.payload ?? {}) as {
    projectKey?: string;
    spaceKey?: string;
    lookbackDays?: number;
  };
  const jobId = `job-${Date.now()}`;
  const now = new Date().toISOString();
  const initialJob: ActiveScanJob = {
    jobId,
    stage: 'QUEUED',
    progressPercent: 5,
    message: 'Queued drift scan job on Forge Async Events (@forge/events)...',
    startedAt: now,
    updatedAt: now,
  };
  await saveActiveScanJob(initialJob);

  try {
    await pipelineQueue.push({
      body: {
        jobId,
        jobType: 'FULL_DRIFT_SCAN',
        triggeredBy: 'MANUAL_UI',
        projectKey: payload.projectKey,
        spaceKey: payload.spaceKey,
        lookbackDays: payload.lookbackDays,
        actor: 'Supervisor Dashboard (Async Queue)',
      },
    });
    return { queued: true, job: initialJob };
  } catch (err) {
    console.warn(
      '[SOPPulse] Async queue push unavailable, falling back to inline scan:',
      err instanceof Error ? err.message : String(err)
    );
    await runFullDriftScan({
      jobId,
      triggeredBy: 'MANUAL_UI',
      projectKey: payload.projectKey,
      spaceKey: payload.spaceKey,
      lookbackDays: payload.lookbackDays,
      actor: 'Supervisor Dashboard',
    });
    const finalJob = await getActiveScanJob();
    const dashboard = await getDashboardSnapshot();
    return { queued: false, job: finalJob, dashboard };
  }
});

resolver.define('getScanJobStatus', async () => {
  const job = await getActiveScanJob();
  if (job && (job.stage === 'COMPLETED' || job.stage === 'FAILED')) {
    const dashboard = await getDashboardSnapshot();
    return { job, dashboard };
  }
  return { job };
});

resolver.define('runScan', async (req) => {
  const payload = (req.payload ?? {}) as {
    projectKey?: string;
    spaceKey?: string;
    lookbackDays?: number;
  };
  await runFullDriftScan({
    triggeredBy: 'MANUAL_UI',
    projectKey: payload.projectKey,
    spaceKey: payload.spaceKey,
    lookbackDays: payload.lookbackDays,
    actor: 'Supervisor Dashboard',
  });
  return await getDashboardSnapshot();
});

resolver.define('reEvaluateProposal', async (req) => {
  const { proposalId } = (req.payload ?? {}) as { proposalId: string };
  await reEvaluateProposal(proposalId);
  return await getDashboardSnapshot();
});

resolver.define('saveEditedSection', async (req) => {
  const payload = (req.payload ?? {}) as {
    proposalId: string;
    sectionHeading: string;
    proposedText: string;
    editedBy?: string;
  };
  const accountId = (req.context as { accountId?: string })?.accountId;
  const user = await getAuthenticatedAtlassianUser();
  await updateProposalSectionText({
    ...payload,
    editedBy: user?.displayName ?? payload.editedBy,
    editorAccountId: user?.accountId ?? accountId,
  });
  return await getDashboardSnapshot();
});

resolver.define('publishProposal', async (req) => {
  const payload = (req.payload ?? {}) as {
    proposalId: string;
    approvedBy?: string;
    approverRole?: string;
    capaId?: string;
    complianceFramework?: 'ISO_9001_IATF_16949' | 'ISO_13485_FDA_CAPA' | 'GENERAL_OPS';
    verificationAttestation?: boolean;
    forceOverride?: boolean;
  };
  const contextAccountId = (req.context as { accountId?: string })?.accountId;
  const verifiedUser = await getAuthenticatedAtlassianUser();

  const result = await approveAndPublishProposal({
    ...payload,
    channel: 'UI',
    actorAccountId: verifiedUser?.accountId ?? contextAccountId,
    approvedBy: verifiedUser?.displayName ?? payload.approvedBy,
  });
  const dashboard = await getDashboardSnapshot();
  return { result, dashboard };
});

resolver.define('rejectProposal', async (req) => {
  const payload = (req.payload ?? {}) as {
    proposalId: string;
    reason?: string;
    rejectedBy?: string;
  };
  const contextAccountId = (req.context as { accountId?: string })?.accountId;
  const verifiedUser = await getAuthenticatedAtlassianUser();
  await rejectProposal({
    ...payload,
    rejectedBy: verifiedUser?.displayName ?? payload.rejectedBy,
    actorAccountId: verifiedUser?.accountId ?? contextAccountId,
  });
  return await getDashboardSnapshot();
});

/**
 * RBAC-protected configuration update (Opus New Issue #4):
 * Requires authenticated admin user (Jira Admin or Project Admin) and strictly enforces
 * faithfulnessThreshold in [70..100] so no user can disable the eval gate.
 */
resolver.define('updateConfig', async (req) => {
  const payload = (req.payload ?? {}) as Partial<AppConfig>;
  const contextAccountId = (req.context as { accountId?: string })?.accountId;
  const currentConfig = await getConfig();

  await authorizeConfigUpdate({
    accountId: contextAccountId,
    projectKey: payload.jsmProjectKey ?? currentConfig.jsmProjectKey,
  });

  const saved = await saveConfig(payload);
  await appendAuditEntry({
    action: 'CONFIG_UPDATED',
    actor: contextAccountId ?? 'Admin',
    actorAccountId: contextAccountId,
    details: `Updated config: JSM=${saved.jsmProjectKey}, Space=${saved.confluenceSpaceKey}, Threshold=${saved.faithfulnessThreshold}%, DemoFallback=${saved.demoModeFallback}.`,
  });

  const envId = extractEnvironmentIdFromContext(req.context);
  if (envId) {
    await saveRuntimeEnvId(envId);
  }

  const jobId = `cfg-job-${Date.now()}`;
  const now = new Date().toISOString();
  try {
    await saveActiveScanJob({
      jobId,
      stage: 'QUEUED',
      progressPercent: 5,
      message: `Queued drift scan for JSM ${saved.jsmProjectKey} vs Confluence ${saved.confluenceSpaceKey}...`,
      startedAt: now,
      updatedAt: now,
    });
    await pipelineQueue.push({
      body: {
        jobId,
        jobType: 'FULL_DRIFT_SCAN',
        triggeredBy: 'MANUAL_UI',
        projectKey: saved.jsmProjectKey,
        spaceKey: saved.confluenceSpaceKey,
        lookbackDays: saved.lookbackDays,
        actor: 'Admin Config Update (Async Queue)',
      },
    });
  } catch {
    await runFullDriftScan({
      jobId,
      triggeredBy: 'MANUAL_UI',
      projectKey: saved.jsmProjectKey,
      spaceKey: saved.confluenceSpaceKey,
      lookbackDays: saved.lookbackDays,
      actor: 'Admin Config Update',
    });
  }
  return await getDashboardSnapshot();
});

resolver.define('simulateHallucinationTrap', async (req) => {
  const { proposalId } = (req.payload ?? {}) as { proposalId: string };
  const proposal = await getProposalById(proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${proposalId}" not found`);
  }
  const config = await getConfig();
  const sampleKey = proposal.sourceIncidents[0]?.key ?? 'SOP-1';

  const poisonedDiffs = [
    computeSectionDiff(
      'Hallucination Stress-Test (Simulated LLM Drift)',
      'Original documented threshold and part specification.',
      [
        `Set emergency shutoff threshold to 51 C and over-torque housing bolts to 42 Nm using Part #OR-999-PTFE [${sampleKey}].`,
        `Replace servo encoder gear assembly every 500 hours per external directive [SOP-999].`,
      ].join('\n')
    ),
  ];

  const report = await evaluateSopDraftFaithfulness({
    proposalId: `${proposal.proposalId}-trap-sim`,
    sectionDiffs: poisonedDiffs,
    sourceIncidents: proposal.sourceIncidents,
    gateThreshold: config.faithfulnessThreshold,
    enableLlmJudge: false,
  });

  return {
    simulatedReport: report,
    injectedClaims: [
      `Set emergency shutoff threshold to 51 C and over-torque housing bolts to 42 Nm using Part #OR-999-PTFE [${sampleKey}].`,
      `Replace servo encoder gear assembly every 500 hours per external directive [SOP-999].`,
    ],
  };
});

resolver.define('getIssueDrift', async (req) => {
  const { issueKey } = (req.payload ?? {}) as { issueKey?: string };
  const contextKey =
    issueKey ??
    ((req.context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ?? 'OPS-101');
  return await getIssueDriftContext(contextKey);
});

resolver.define('draftPatchForIssue', async (req) => {
  const { issueKey, sopPageId } = (req.payload ?? {}) as {
    issueKey: string;
    sopPageId?: string;
  };
  const proposal = await generateProposalForTarget({
    clusterIdOrIssueKey: issueKey,
    sopPageId,
    actor: 'JSM Issue Panel',
  });
  const issueContext = await getIssueDriftContext(issueKey);
  return { proposal, issueContext };
});

export const uiResolverHandler = resolver.getDefinitions();
