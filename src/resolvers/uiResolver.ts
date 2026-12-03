import { Queue } from '@forge/events';
import Resolver from '@forge/resolver';
import { computeSectionDiff } from '../services/diffService';
import { evaluateSopDraftFaithfulness } from '../services/evalService';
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
  getActiveScanJob,
  getConfig,
  getProposalById,
  saveActiveScanJob,
  saveConfig,
} from '../storage/proposalStore';
import type { ActiveScanJob, AppConfig } from '../types/domain';

const resolver = new Resolver();
const pipelineQueue = new Queue({ key: 'soppulse-pipeline-queue' });

resolver.define('getDashboard', async () => {
  return await getDashboardSnapshot();
});

/**
 * Enqueues a full drift scan onto Forge Async Events (@forge/events) with up to 300s worker timeout,
 * preventing 25s synchronous resolver timeouts when running live Claude Haiku 5.5 + Sonnet 5.5 calls.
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
  await updateProposalSectionText(payload);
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
  const accountId = (req.context as { accountId?: string })?.accountId;
  const result = await approveAndPublishProposal({
    ...payload,
    channel: 'UI',
    actorAccountId: accountId,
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
  await rejectProposal(payload);
  return await getDashboardSnapshot();
});

resolver.define('updateConfig', async (req) => {
  const payload = (req.payload ?? {}) as Partial<AppConfig>;
  await saveConfig(payload);
  await runFullDriftScan({
    triggeredBy: 'MANUAL_UI',
    projectKey: payload.jsmProjectKey,
    spaceKey: payload.confluenceSpaceKey,
    lookbackDays: payload.lookbackDays,
    actor: 'Config Updated',
  });
  return await getDashboardSnapshot();
});

/**
 * Interactive Eval Gate stress-test: injects a synthetic hallucinated measurement (42 Nm / 51 C)
 * and a fabricated JSM citation ([OPS-999]) into a copy of the proposal and runs the REAL
 * Faithfulness Eval engine so supervisors & judges can see the BLOCK gate in action without
 * mutating the stored grounded proposal.
 */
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
