import type {
  ActiveScanJob,
  AppConfig,
  CapaSignOff,
  ComplianceFramework,
  DashboardSnapshot,
  IncidentCluster,
  IncidentTicket,
  ScanJobStage,
  ScanRunRecord,
  SopDocument,
  SopProposal,
} from '../types/domain';
import {
  appendAuditEntry,
  getActiveScanJob,
  getAuditLog,
  getClusters,
  getConfig,
  getProposalById,
  getProposals,
  getRuntimeEnvId,
  getScanRuns,
  recordScanRun,
  saveActiveScanJob,
  saveClusters,
  saveProposals,
  upsertProposal,
} from '../storage/proposalStore';
import { clusterIncidentsAndMatchSops, scoreSopMatch } from './clusteringService';
import {
  applySectionPatchesToStorageHtml,
  fetchConfluenceSops,
  publishConfluenceSopUpdate,
  type ConfluencePublishClient,
} from './confluenceService';
import { computeSectionDiff } from './diffService';
import { computeSopEffectivenessMatrix } from './effectivenessService';
import {
  containsExactIdentifier,
  containsExactToken,
  evaluateSopDraftFaithfulness,
  extractPartAndCodeIdentifiers,
  extractTechnicalMeasurements,
  extractTrustedEvidenceText,
  type LlmJudgeCaller,
} from './evalService';
import {
  fetchClosedJsmIncidents,
  fetchIncidentByKey,
  postCapaClosureCommentsToJsm,
  postDriftAlertCommentToJsm,
  type JsmCommentClient,
} from './jsmService';
import { generateSopRevisionDraft } from './sopHealerService';

export class EvalGateRejectedError extends Error {
  public readonly code = 'EVAL_GATE_REJECTED';
  public readonly gateStatus: string;
  public readonly commandCenterUrl: string;

  constructor(message: string, gateStatus: string, commandCenterUrl: string) {
    super(message);
    this.name = 'EvalGateRejectedError';
    this.gateStatus = gateStatus;
    this.commandCenterUrl = commandCenterUrl;
  }
}

export class ProposalStateError extends Error {
  public readonly code = 'INVALID_PROPOSAL_STATE';
  public readonly currentStatus: string;

  constructor(proposalId: string, currentStatus: string, message: string) {
    super(message);
    this.name = 'ProposalStateError';
    this.currentStatus = currentStatus;
  }
}

const SOPPULSE_APP_UUID = '7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7';

export function buildCommandCenterUrl(
  spaceKey: string,
  proposalId?: string,
  environmentId?: string | null
): string {
  const encodedSpace = encodeURIComponent(spaceKey);
  const envId = environmentId?.trim();
  const base = envId
    ? `/wiki/spaces/${encodedSpace}/apps/${SOPPULSE_APP_UUID}/${encodeURIComponent(envId)}/soppulse`
    : `/wiki/spaces/${encodedSpace}/apps/${SOPPULSE_APP_UUID}`;
  return proposalId ? `${base}?proposalId=${encodeURIComponent(proposalId)}` : base;
}

/**
 * Fast <2s scan-and-cluster helper for Rovo Agent & MCP `scan-incident-drift`
 * so interactive Rovo tool calls never hit the ~20s synchronous action timeout.
 */
export async function fastScanClustersForAgent(params: {
  projectKey?: string;
  spaceKey?: string;
  lookbackDays?: number;
}): Promise<{
  incidentsScanned: number;
  clusters: IncidentCluster[];
  existingProposals: SopProposal[];
  needsAsyncDrafting: boolean;
  dataSource: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX';
  projectKey: string;
  spaceKey: string;
  lookbackDays: number;
}> {
  const config = await getConfig();
  const projectKey = params.projectKey ?? config.jsmProjectKey;
  const spaceKey = params.spaceKey ?? config.confluenceSpaceKey;
  const lookbackDays = params.lookbackDays ?? config.lookbackDays;

  const [jsmRes, confRes] = await Promise.all([
    fetchClosedJsmIncidents({
      projectKey,
      lookbackDays,
      demoModeFallback: config.demoModeFallback,
    }),
    fetchConfluenceSops(spaceKey, {
      demoModeFallback: config.demoModeFallback,
    }),
  ]);

  const clusters = clusterIncidentsAndMatchSops(
    jsmRes.incidents,
    confRes.sops,
    config.minClusterSize
  );
  await saveClusters(clusters);

  const allProposals = await getProposals();
  const clusterIds = new Set(clusters.map((c) => c.clusterId));
  const matchingProposals = allProposals.filter((p) => clusterIds.has(p.clusterId));
  const missingClusterDraft = clusters.some(
    (c) => !matchingProposals.some((p) => p.clusterId === c.clusterId)
  );

  const dataSource =
    jsmRes.source === 'LIVE_ATLASSIAN' && confRes.source === 'LIVE_ATLASSIAN'
      ? 'LIVE_ATLASSIAN'
      : 'DEMO_SANDBOX';

  return {
    incidentsScanned: jsmRes.incidents.length,
    clusters,
    existingProposals: matchingProposals,
    needsAsyncDrafting: clusters.length > 0 && missingClusterDraft,
    dataSource,
    projectKey,
    spaceKey,
    lookbackDays,
  };
}

/**
 * Bounded concurrency worker pool (prevents unbounded Promise.all bursts against @forge/llm & REST APIs).
 */
export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  const maxWorkers = Math.max(1, Math.min(limit, items.length));
  let cursor = 0;

  const runners = Array.from({ length: maxWorkers }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
}

export async function runFullDriftScan(params: {
  triggeredBy: ScanRunRecord['triggeredBy'];
  projectKey?: string;
  spaceKey?: string;
  lookbackDays?: number;
  actor?: string;
  jobId?: string;
  llmJudgeCaller?: LlmJudgeCaller;
  concurrency?: number;
}): Promise<{
  run: ScanRunRecord;
  clusters: IncidentCluster[];
  proposals: SopProposal[];
  dataSource: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX';
}> {
  const config = await getConfig();
  const projectKey = params.projectKey ?? config.jsmProjectKey;
  const spaceKey = params.spaceKey ?? config.confluenceSpaceKey;
  const lookbackDays = params.lookbackDays ?? config.lookbackDays;
  const startedAt = new Date().toISOString();
  const jobId = params.jobId ?? `job-${Date.now()}`;

  const updateJob = async (
    stage: ScanJobStage,
    progressPercent: number,
    message: string,
    extra: Partial<ActiveScanJob> = {}
  ) => {
    await saveActiveScanJob({
      jobId,
      stage,
      progressPercent,
      message,
      startedAt,
      updatedAt: new Date().toISOString(),
      ...extra,
    });
  };

  const run: ScanRunRecord = {
    runId: `run-${Date.now()}`,
    triggeredBy: params.triggeredBy,
    startedAt,
    status: 'RUNNING',
    incidentsScanned: 0,
    clustersFound: 0,
    proposalsCreated: 0,
  };
  await recordScanRun(run);
  await updateJob(
    'FETCHING_JSM_AND_SOPS',
    15,
    `Fetching closed JSM incidents (${projectKey}) and Confluence SOPs (${spaceKey})...`
  );

  try {
    const [jsmRes, confRes] = await Promise.all([
      fetchClosedJsmIncidents({
        projectKey,
        lookbackDays,
        demoModeFallback: config.demoModeFallback,
      }),
      fetchConfluenceSops(spaceKey, {
        demoModeFallback: config.demoModeFallback,
      }),
    ]);

    await updateJob(
      'CLUSTERING_ROOT_CAUSES',
      35,
      `Clustering ${jsmRes.incidents.length} closed JSM tickets & matching against ${confRes.sops.length} SOPs...`,
      { incidentsScanned: jsmRes.incidents.length }
    );

    const clusters = clusterIncidentsAndMatchSops(
      jsmRes.incidents,
      confRes.sops,
      config.minClusterSize
    );
    await saveClusters(clusters);

    const existingProposals = await getProposals();
    const existingByCluster = new Map(existingProposals.map((p) => [p.clusterId, p]));

    await updateJob(
      'DRAFTING_WITH_HAIKU',
      50,
      `Drafting ${clusters.length} SOP revisions (bounded concurrency = ${params.concurrency ?? 3}) with Claude Haiku 5.5...`,
      { incidentsScanned: jsmRes.incidents.length, clustersFound: clusters.length }
    );

    let evaluatedCount = 0;
    const processed = await runWithConcurrency(clusters, params.concurrency ?? 3, async (cluster) => {
      const existing = existingByCluster.get(cluster.clusterId);
      if (existing && existing.status === 'PUBLISHED') {
        evaluatedCount++;
        return existing;
      }

      const sop = confRes.sops.find((s) => s.pageId === cluster.matchedSopPageId);
      if (!sop) return null;

      const proposal = await buildEvaluatedProposal(
        cluster,
        sop,
        config,
        async () => {
          await updateJob(
            'EVALUATING_WITH_SONNET_JUDGE',
            Math.min(
              92,
              65 + Math.round(((evaluatedCount + 0.5) / Math.max(1, clusters.length)) * 28)
            ),
            `Auditing ${cluster.equipmentId} faithfulness with Claude Sonnet 5.5 Judge...`,
            { incidentsScanned: jsmRes.incidents.length, clustersFound: clusters.length }
          );
        },
        params.llmJudgeCaller
      );

      evaluatedCount++;
      await updateJob(
        'EVALUATING_WITH_SONNET_JUDGE',
        Math.min(95, 65 + Math.round((evaluatedCount / Math.max(1, clusters.length)) * 30)),
        `Evaluated ${evaluatedCount}/${clusters.length} SOP proposals (Claude Sonnet 5.5 Judge)...`,
        { incidentsScanned: jsmRes.incidents.length, clustersFound: clusters.length }
      );
      return proposal;
    });

    const updatedProposals: SopProposal[] = processed.filter(
      (p): p is SopProposal => p !== null
    );

    await saveProposals(updatedProposals);

    run.status = 'COMPLETED';
    run.completedAt = new Date().toISOString();
    run.incidentsScanned = jsmRes.incidents.length;
    run.clustersFound = clusters.length;
    run.proposalsCreated = updatedProposals.filter(
      (p) => p.status === 'PENDING_REVIEW' || p.status === 'AWAITING_CAPA_SIGN_OFF'
    ).length;
    await recordScanRun(run);

    await updateJob(
      'COMPLETED',
      100,
      `Completed: ${run.incidentsScanned} incidents analyzed, ${run.clustersFound} SOP drift clusters evaluated.`,
      { incidentsScanned: run.incidentsScanned, clustersFound: run.clustersFound }
    );

    await appendAuditEntry({
      action: 'SCAN_COMPLETED',
      actor: params.actor ?? params.triggeredBy,
      details: `Scanned ${run.incidentsScanned} closed JSM incidents, found ${run.clustersFound} recurring SOP drift clusters, generated ${run.proposalsCreated} faithfulness-evaluated drafts.`,
    });

    const dataSource =
      jsmRes.source === 'LIVE_ATLASSIAN' && confRes.source === 'LIVE_ATLASSIAN'
        ? 'LIVE_ATLASSIAN'
        : 'DEMO_SANDBOX';

    return { run, clusters, proposals: updatedProposals, dataSource };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    run.status = 'FAILED';
    run.completedAt = new Date().toISOString();
    run.errorMessage = errMsg;
    await recordScanRun(run);
    await updateJob('FAILED', 100, `Scan failed: ${errMsg}`, { errorMessage: errMsg });
    throw err;
  }
}

export async function buildEvaluatedProposal(
  cluster: IncidentCluster,
  sop: SopDocument,
  config: AppConfig,
  onBeforeEval?: () => Promise<void>,
  llmJudgeCaller?: LlmJudgeCaller
): Promise<SopProposal> {
  const proposalId = `prop-${cluster.clusterId.replace(/^cluster-/, '')}-v${sop.version + 1}`;
  const draft = await generateSopRevisionDraft(cluster, sop);

  if (onBeforeEval) {
    await onBeforeEval();
  }

  const faithfulness = await evaluateSopDraftFaithfulness({
    proposalId,
    sectionDiffs: draft.sectionDiffs,
    sourceIncidents: cluster.incidents,
    gateThreshold: config.faithfulnessThreshold,
    llmJudgeCaller,
  });

  const proposedStorageHtml = applySectionPatchesToStorageHtml(
    sop,
    draft.updatedSectionsByHeading,
    {
      proposalId,
      faithfulnessScore: faithfulness.faithfulnessScore,
      sourceIncidentKeys: cluster.incidentKeys,
      approvedBy: 'Pending Supervisor Approval',
      publishedAt: new Date().toISOString(),
    }
  );

  const now = new Date().toISOString();

  return {
    proposalId,
    clusterId: cluster.clusterId,
    clusterTitle: cluster.title,
    equipmentId: cluster.equipmentId,
    severity: cluster.severity,
    sopPageId: sop.pageId,
    sopTitle: sop.title,
    sopCurrentVersion: sop.version,
    sopWebUrl: sop.webUrl,
    status: 'PENDING_REVIEW',
    createdAt: now,
    updatedAt: now,
    executiveSummary: draft.executiveSummary,
    driftItems: draft.driftItems,
    sectionDiffs: draft.sectionDiffs,
    proposedStorageHtml,
    sourceIncidents: cluster.incidents,
    faithfulness,
    llmEngine: draft.llmEngine,
  };
}

export async function generateProposalForTarget(params: {
  clusterIdOrIssueKey: string;
  sopPageId?: string;
  actor?: string;
  llmJudgeCaller?: LlmJudgeCaller;
}): Promise<SopProposal> {
  const config = await getConfig();
  const { sops } = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });

  let clusters = await getClusters();
  if (clusters.length === 0) {
    const { incidents } = await fetchClosedJsmIncidents({
      projectKey: config.jsmProjectKey,
      lookbackDays: config.lookbackDays,
      demoModeFallback: config.demoModeFallback,
    });
    clusters = clusterIncidentsAndMatchSops(incidents, sops, config.minClusterSize);
    await saveClusters(clusters);
  }

  let targetCluster = clusters.find(
    (c) =>
      c.clusterId.toLowerCase() === params.clusterIdOrIssueKey.toLowerCase() ||
      c.equipmentId.toLowerCase() === params.clusterIdOrIssueKey.toLowerCase() ||
      c.incidentKeys.some((k) => k.toLowerCase() === params.clusterIdOrIssueKey.toLowerCase())
  );

  if (!targetCluster) {
    const incident = await fetchIncidentByKey(params.clusterIdOrIssueKey, {
      demoModeFallback: config.demoModeFallback,
    });
    if (!incident) {
      throw new Error(
        `No incident cluster or JSM issue found matching "${params.clusterIdOrIssueKey}"`
      );
    }

    const bestSop =
      (params.sopPageId ? sops.find((s) => s.pageId === params.sopPageId) : undefined) ??
      [...sops].sort((a, b) => scoreSopMatch([incident], b) - scoreSopMatch([incident], a))[0];

    if (!bestSop) {
      throw new Error('No Confluence SOP pages found to match against');
    }

    targetCluster = {
      clusterId: `cluster-${incident.key.toLowerCase()}`,
      title: `${incident.equipmentId} SOP Patch from ${incident.key}`,
      equipmentId: incident.equipmentId,
      component: incident.component,
      rootCauseSummary: incident.resolutionNotes.slice(0, 180),
      frequency: 1,
      severity: incident.severity,
      incidentKeys: [incident.key],
      incidents: [incident],
      matchedSopPageId: bestSop.pageId,
      matchedSopTitle: bestSop.title,
      matchConfidence: scoreSopMatch([incident], bestSop),
      detectedAt: new Date().toISOString(),
    };
  }

  const targetSop =
    (params.sopPageId ? sops.find((s) => s.pageId === params.sopPageId) : undefined) ??
    sops.find((s) => s.pageId === targetCluster!.matchedSopPageId);

  if (!targetSop) {
    throw new Error(`Matched SOP page "${targetCluster.matchedSopPageId}" not found in Confluence`);
  }

  const proposal = await buildEvaluatedProposal(
    targetCluster,
    targetSop,
    config,
    undefined,
    params.llmJudgeCaller
  );
  await upsertProposal(proposal);

  await appendAuditEntry({
    action: 'DRAFT_CREATED',
    actor: params.actor ?? 'SOPPulse Agent',
    proposalId: proposal.proposalId,
    sopPageId: proposal.sopPageId,
    sopTitle: proposal.sopTitle,
    details: `Generated SOP revision draft (${proposal.driftItems.length} drift items, Faithfulness: ${proposal.faithfulness.faithfulnessScore}%).`,
  });

  return proposal;
}

export async function reEvaluateProposal(
  proposalId: string,
  llmJudgeCaller?: LlmJudgeCaller
): Promise<SopProposal> {
  const proposal = await getProposalById(proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${proposalId}" not found`);
  }
  const config = await getConfig();
  const faithfulness = await evaluateSopDraftFaithfulness({
    proposalId: proposal.proposalId,
    sectionDiffs: proposal.sectionDiffs,
    sourceIncidents: proposal.sourceIncidents,
    gateThreshold: config.faithfulnessThreshold,
    llmJudgeCaller,
  });

  const updated: SopProposal = {
    ...proposal,
    faithfulness,
    updatedAt: new Date().toISOString(),
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'EVAL_COMPLETED',
    actor: 'Faithfulness Eval Engine',
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Re-evaluated faithfulness: ${faithfulness.faithfulnessScore}% (${faithfulness.gateStatus}), ${faithfulness.supportedClaims}/${faithfulness.totalClaims} claims supported.`,
  });

  return updated;
}

export async function updateProposalSectionText(params: {
  proposalId: string;
  sectionHeading: string;
  proposedText: string;
  editedBy?: string;
  editorAccountId?: string;
  llmJudgeCaller?: LlmJudgeCaller;
}): Promise<SopProposal> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
  }
  if (proposal.status === 'PUBLISHED' || proposal.status === 'REJECTED') {
    throw new ProposalStateError(
      proposal.proposalId,
      proposal.status,
      `Cannot edit proposal "${proposal.proposalId}" because its status is ${proposal.status}.`
    );
  }

  const config = await getConfig();
  const updatedSectionDiffs = proposal.sectionDiffs.map((diff) => {
    if (diff.sectionHeading !== params.sectionHeading) return diff;
    return computeSectionDiff(diff.sectionHeading, diff.originalText, params.proposedText);
  });

  const faithfulness = await evaluateSopDraftFaithfulness({
    proposalId: proposal.proposalId,
    sectionDiffs: updatedSectionDiffs,
    sourceIncidents: proposal.sourceIncidents,
    gateThreshold: config.faithfulnessThreshold,
    llmJudgeCaller: params.llmJudgeCaller,
  });

  const { sops } = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });
  const currentSop = sops.find((s) => s.pageId === proposal.sopPageId);
  const updatedSectionsMap = new Map(
    updatedSectionDiffs.filter((d) => d.hasChanges).map((d) => [d.sectionHeading, d.proposedText])
  );

  const rebuiltHtml = currentSop
    ? applySectionPatchesToStorageHtml(currentSop, updatedSectionsMap, {
        proposalId: proposal.proposalId,
        faithfulnessScore: faithfulness.faithfulnessScore,
        sourceIncidentKeys: proposal.sourceIncidents.map((i) => i.key),
        approvedBy: 'Pending Supervisor Approval',
        publishedAt: new Date().toISOString(),
      })
    : proposal.proposedStorageHtml;

  const updated: SopProposal = {
    ...proposal,
    sectionDiffs: updatedSectionDiffs,
    faithfulness,
    proposedStorageHtml: rebuiltHtml,
    updatedAt: new Date().toISOString(),
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'EVAL_COMPLETED',
    actor: params.editedBy ?? 'Operations Supervisor (Inline Edit)',
    actorAccountId: params.editorAccountId,
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Edited section "${params.sectionHeading}" & re-evaluated faithfulness: ${faithfulness.faithfulnessScore}% (${faithfulness.gateStatus}).`,
  });

  return updated;
}

/**
 * Rovo/MCP Submission Path (Opus New Issue #1):
 * AI agents can NEVER sign CAPA or directly publish to Confluence.
 * They can ONLY submit a PASS proposal into `AWAITING_CAPA_SIGN_OFF` and hand the supervisor
 * the direct Command Center URL for human electronic sign-off.
 */
export async function submitProposalForSupervisorApproval(params: {
  proposalId: string;
  requestedBy?: string;
}): Promise<{ proposal: SopProposal; commandCenterUrl: string }> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
  }

  if (proposal.status === 'REJECTED' || proposal.status === 'PUBLISHED') {
    throw new ProposalStateError(
      proposal.proposalId,
      proposal.status,
      `Cannot submit proposal "${proposal.proposalId}" for approval because its status is ${proposal.status}.`
    );
  }

  const config = await getConfig();
  const envId = await getRuntimeEnvId();
  const commandCenterUrl = buildCommandCenterUrl(config.confluenceSpaceKey, proposal.proposalId, envId);
  const gateStatus = proposal.faithfulness.gateStatus;

  if (gateStatus === 'BLOCK' || gateStatus === 'WARN') {
    throw new EvalGateRejectedError(
      `Submission refused because Faithfulness Eval Gate is ${gateStatus} (${proposal.faithfulness.faithfulnessScore}%${proposal.faithfulness.judgeUnavailable ? ', deterministic-only' : ''}). Please review manually in SOPPulse Command Center: ${commandCenterUrl}`,
      gateStatus,
      commandCenterUrl
    );
  }

  const now = new Date().toISOString();
  const requester = params.requestedBy?.trim() || 'SOPPulse Rovo/MCP Agent';
  const updated: SopProposal = {
    ...proposal,
    status: 'AWAITING_CAPA_SIGN_OFF',
    approvalRequestedAt: now,
    approvalRequestedBy: requester,
    updatedAt: now,
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'APPROVAL_REQUESTED',
    actor: requester,
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Submitted faithfulness-verified draft (${updated.faithfulness.faithfulnessScore}% PASS) for human CAPA electronic sign-off in Command Center.`,
  });

  return { proposal: updated, commandCenterUrl };
}

/**
 * Controlled CAPA Electronic Sign-off & Publish:
 * - New Issue #3: `channel` defaults to `'ROVO_MCP'` (strictest path) — callers MUST explicitly
 *   pass `channel: 'UI'` AND an authenticated `actorAccountId`.
 * - New Issue #1: `ROVO_MCP` channel is unconditionally prohibited from signing CAPA or publishing.
 * - New Issue #2: Rejects `REJECTED` or already `PUBLISHED` proposals.
 * - P1-7: Records verified `actorAccountId` in `CapaSignOff`, Confluence Audit Trail, and Audit Log;
 *   calls Confluence & JSM using `api.asUser()`.
 * - P1-8: Enforces `SOP_VERSION_CONFLICT` optimistic concurrency check.
 * - Bidirectional CAPA: Posts closure audit comments back to linked JSM incident tickets.
 */
export async function approveAndPublishProposal(params: {
  proposalId: string;
  channel?: 'UI' | 'ROVO_MCP';
  actorAccountId?: string;
  approvedBy?: string;
  approverRole?: string;
  capaId?: string;
  complianceFramework?: ComplianceFramework;
  verificationAttestation?: boolean;
  forceOverride?: boolean;
  confluenceClient?: ConfluencePublishClient;
  jsmCommentClient?: JsmCommentClient;
}): Promise<{ proposal: SopProposal; publishedToCloud: boolean; jsmBacklinksPosted: number }> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
  }

  const config = await getConfig();
  const envId = await getRuntimeEnvId();
  const commandCenterUrl = buildCommandCenterUrl(config.confluenceSpaceKey, proposal.proposalId, envId);

  // New Issue #3: Default to the STRICTEST channel ('ROVO_MCP'), never lenient 'UI'
  const channel = params.channel ?? 'ROVO_MCP';

  // New Issue #1: Only authenticated human UI supervisors can execute CAPA electronic sign-off & publish
  if (channel !== 'UI') {
    throw new EvalGateRejectedError(
      `AI/Agent channel (${channel}) is not permitted to sign CAPA or publish directly to Confluence. Please review and sign CAPA manually in SOPPulse Command Center: ${commandCenterUrl}`,
      proposal.faithfulness.gateStatus,
      commandCenterUrl
    );
  }

  // New Issue #2: Strict proposal state check — never publish REJECTED or already PUBLISHED proposals
  if (proposal.status === 'REJECTED' || proposal.status === 'PUBLISHED') {
    throw new ProposalStateError(
      proposal.proposalId,
      proposal.status,
      `Cannot publish proposal "${proposal.proposalId}" because its status is ${proposal.status}.`
    );
  }

  // P1-7: Authenticated Atlassian accountId is mandatory for controlled CAPA sign-off
  const actorAccountId = params.actorAccountId?.trim();
  if (!actorAccountId) {
    throw new EvalGateRejectedError(
      `Controlled CAPA electronic sign-off requires an authenticated Atlassian user accountId. Please sign in and approve in SOPPulse Command Center: ${commandCenterUrl}`,
      proposal.faithfulness.gateStatus,
      commandCenterUrl
    );
  }

  const gateStatus = proposal.faithfulness.gateStatus;
  if (gateStatus === 'BLOCK' && !params.forceOverride) {
    throw new EvalGateRejectedError(
      `Publish blocked by Faithfulness Eval Gate (${proposal.faithfulness.faithfulnessScore}%, ${proposal.faithfulness.contradictedClaims} contradicted claim(s)). Resolve flagged claims or explicitly override as an authenticated supervisor in Command Center: ${commandCenterUrl}`,
      gateStatus,
      commandCenterUrl
    );
  }

  if (!params.verificationAttestation) {
    throw new Error('Controlled CAPA electronic sign-off requires explicit verificationAttestation=true.');
  }

  const approvedBy = params.approvedBy?.trim() || 'Authenticated Supervisor';
  const approverRole = params.approverRole?.trim() || 'Plant Reliability & QA Lead';
  const publishedAt = new Date().toISOString();
  const defaultCapaId = `CAPA-2026-${proposal.equipmentId.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase()}`;
  const capaId = params.capaId?.trim() || defaultCapaId;
  const framework: ComplianceFramework = params.complianceFramework ?? 'ISO_9001_IATF_16949';

  const capaSignOff: CapaSignOff = {
    capaId,
    framework,
    approverName: approvedBy,
    approverAccountId: actorAccountId,
    approverRole,
    verificationAttestation: true,
    signedAt: publishedAt,
  };

  const { sops } = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });
  const currentSop = sops.find((s) => s.pageId === proposal.sopPageId);
  const updatedSectionsMap = new Map(
    proposal.sectionDiffs.filter((d) => d.hasChanges).map((d) => [d.sectionHeading, d.proposedText])
  );

  const finalHtml = currentSop
    ? applySectionPatchesToStorageHtml(currentSop, updatedSectionsMap, {
        proposalId: proposal.proposalId,
        capaId: capaSignOff.capaId,
        complianceFramework: capaSignOff.framework,
        faithfulnessScore: proposal.faithfulness.faithfulnessScore,
        sourceIncidentKeys: proposal.sourceIncidents.map((i) => i.key),
        approvedBy,
        approverAccountId: actorAccountId,
        approverRole,
        publishedAt,
      })
    : proposal.proposedStorageHtml;

  const publishRes = await publishConfluenceSopUpdate({
    pageId: proposal.sopPageId,
    title: proposal.sopTitle,
    newStorageHtml: finalHtml,
    currentVersion: proposal.sopCurrentVersion,
    versionMessage: `SOPPulse Controlled CAPA (${capaSignOff.capaId} | ${capaSignOff.framework}): Faithfulness ${proposal.faithfulness.faithfulnessScore}% | Signed: ${approvedBy} [${actorAccountId}] | Sources: ${proposal.sourceIncidents.map((i) => i.key).join(', ')}`,
    demoModeFallback: config.demoModeFallback,
    useAsUser: true,
    client: params.confluenceClient,
  });

  // Bidirectional CAPA Traceability: Post closure audit comment back to linked JSM tickets
  const jsmBacklinkRes = await postCapaClosureCommentsToJsm({
    incidentKeys: proposal.sourceIncidents.map((i) => i.key),
    capaSignOff,
    sopTitle: proposal.sopTitle,
    sopNewVersion: publishRes.newVersion,
    sopWebUrl: proposal.sopWebUrl,
    faithfulnessScore: proposal.faithfulness.faithfulnessScore,
    demoModeFallback: config.demoModeFallback,
    useAsUser: true,
    client: params.jsmCommentClient,
  });

  const updated: SopProposal = {
    ...proposal,
    status: 'PUBLISHED',
    sopNewVersion: publishRes.newVersion,
    publishedAt,
    publishedBy: approvedBy,
    capaSignOff,
    jsmBacklinksPosted: jsmBacklinkRes.postedCount,
    proposedStorageHtml: finalHtml,
    updatedAt: publishedAt,
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'SOP_PUBLISHED',
    actor: `${approvedBy} (${approverRole})`,
    actorAccountId,
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `[${capaSignOff.capaId} • ${capaSignOff.framework}] Published ${updated.sopTitle} v${publishRes.newVersion} (accountId=${actorAccountId}, JSM backlinks=${jsmBacklinkRes.postedCount}/${proposal.sourceIncidents.length}, Faithfulness=${updated.faithfulness.faithfulnessScore}%).`,
  });

  return {
    proposal: updated,
    publishedToCloud: publishRes.publishedToCloud,
    jsmBacklinksPosted: jsmBacklinkRes.postedCount,
  };
}

export async function rejectProposal(params: {
  proposalId: string;
  reason?: string;
  rejectedBy?: string;
  actorAccountId?: string;
}): Promise<SopProposal> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
  }

  const updated: SopProposal = {
    ...proposal,
    status: 'REJECTED',
    rejectionReason: params.reason ?? 'Dismissed by operations supervisor',
    updatedAt: new Date().toISOString(),
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'DRAFT_REJECTED',
    actor: params.rejectedBy ?? 'Operations Supervisor',
    actorAccountId: params.actorAccountId,
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Rejected draft: ${updated.rejectionReason}`,
  });

  return updated;
}

export async function getDashboardSnapshot(): Promise<DashboardSnapshot> {
  const config = await getConfig();
  let proposals = await getProposals();
  let clusters = await getClusters();
  let dataSource: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX' = 'LIVE_ATLASSIAN';

  const confRes = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });
  dataSource = confRes.source;

  if (proposals.length === 0) {
    const initial = await runFullDriftScan({
      triggeredBy: 'MANUAL_UI',
      actor: 'Initial Auto-Scan',
    });
    proposals = initial.proposals;
    clusters = initial.clusters;
    dataSource = initial.dataSource;
  }

  const recentRuns = await getScanRuns();
  const auditLog = await getAuditLog();
  const activeJob = await getActiveScanJob();

  // Compute ISO 9001 / 13485 CAPA Effectiveness Verification from closed JSM incidents vs. SOP publish dates
  let allIncidentsForEffectiveness: IncidentTicket[] = [];
  try {
    const jsmAll = await fetchClosedJsmIncidents({
      projectKey: config.jsmProjectKey,
      lookbackDays: Math.max(config.lookbackDays, 60),
      demoModeFallback: config.demoModeFallback,
    });
    allIncidentsForEffectiveness = jsmAll.incidents;
  } catch {
    // Fall back to source incidents already cached on proposals if Jira is transiently unavailable
    const seen = new Map<string, IncidentTicket>();
    for (const p of proposals) {
      for (const inc of p.sourceIncidents) {
        seen.set(inc.key.toUpperCase(), inc);
      }
    }
    allIncidentsForEffectiveness = Array.from(seen.values());
  }

  const effectiveness = computeSopEffectivenessMatrix({
    sops: confRes.sops,
    proposals,
    incidents: allIncidentsForEffectiveness,
    windowDays: config.lookbackDays,
  });

  const activeDriftAlerts = proposals.filter(
    (p) => p.status === 'PENDING_REVIEW' || p.status === 'AWAITING_CAPA_SIGN_OFF'
  ).length;
  const publishedHeals = proposals.filter((p) => p.status === 'PUBLISHED').length;
  const meanFaithfulnessScore =
    proposals.length > 0
      ? Math.round(
          proposals.reduce((sum, p) => sum + p.faithfulness.faithfulnessScore, 0) / proposals.length
        )
      : 100;
  const incidentsAnalyzed = recentRuns[0]?.incidentsScanned ?? allIncidentsForEffectiveness.length;
  const estimatedHoursSaved = Number(
    (proposals.reduce((sum, p) => sum + p.sourceIncidents.length, 0) * 1.4).toFixed(1)
  );

  return {
    config,
    proposals,
    clusters,
    sops: confRes.sops,
    effectivenessBySopPageId: effectiveness.bySopPageId,
    recentRuns,
    auditLog,
    activeJob,
    metrics: {
      activeDriftAlerts,
      publishedHeals,
      meanFaithfulnessScore,
      incidentsAnalyzed,
      estimatedHoursSaved,
      verifiedRecurrenceReductionPct: effectiveness.overallReductionPct,
      verifiedCapaCount: effectiveness.verifiedCapaCount,
    },
    dataSource,
  };
}

export async function getIssueDriftContext(issueKey: string): Promise<{
  incident: IncidentTicket | null;
  matchedSop: SopDocument | null;
  matchConfidence: number;
  existingProposal: SopProposal | null;
  relatedIncidentCount: number;
}> {
  const config = await getConfig();
  const incident = await fetchIncidentByKey(issueKey, {
    demoModeFallback: config.demoModeFallback,
  });
  if (!incident) {
    return {
      incident: null,
      matchedSop: null,
      matchConfidence: 0,
      existingProposal: null,
      relatedIncidentCount: 0,
    };
  }

  const { sops } = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });

  let bestSop: SopDocument | null = null;
  let bestScore = 0;
  for (const sop of sops) {
    const score = scoreSopMatch([incident], sop);
    if (score > bestScore) {
      bestScore = score;
      bestSop = sop;
    }
  }

  let proposals = await getProposals();
  if (proposals.length === 0) {
    const initial = await runFullDriftScan({ triggeredBy: 'JSM_PANEL', actor: 'JSM Issue Panel' });
    proposals = initial.proposals;
  }

  const existingProposal =
    proposals.find(
      (p) =>
        p.sourceIncidents.some((i) => i.key.toUpperCase() === incident.key.toUpperCase()) ||
        (bestSop && p.sopPageId === bestSop.pageId)
    ) ?? null;

  return {
    incident,
    matchedSop: bestSop,
    matchConfidence: bestScore,
    existingProposal,
    relatedIncidentCount: existingProposal?.sourceIncidents.length ?? 1,
  };
}

const RESOLVED_STATUS_REGEX = /\b(?:resolved|done|closed|completed|fixed)\b/i;

export function isResolvedStatusTransition(params: {
  changelogItems?: Array<{ field?: string; fromString?: string; toString?: string }>;
  statusName?: string;
  statusCategoryKey?: string;
}): boolean {
  const items = params.changelogItems ?? [];
  if (items.length > 0) {
    const statusChange = items.find((i) => (i.field ?? '').toLowerCase() === 'status');
    if (!statusChange) return false;
    const wasAlreadyDone = RESOLVED_STATUS_REGEX.test(statusChange.fromString ?? '');
    const isNowDone = RESOLVED_STATUS_REGEX.test(statusChange.toString ?? '');
    return isNowDone && !wasAlreadyDone;
  }
  return (
    params.statusCategoryKey?.toLowerCase() === 'done' ||
    RESOLVED_STATUS_REGEX.test(params.statusName ?? '')
  );
}

/**
 * Event-Driven Zero-Touch Drift Check (Opus Tier-1 #3):
 * Triggered automatically on `avi:jira:updated:issue` when a JSM ticket transitions to Resolved/Done.
 * Compares trusted technician resolution parameters against the matched Confluence SOP; if divergent,
 * posts a single idempotent internal drift alert comment linking straight to Command Center.
 */
export async function handleIssueResolvedDriftCheck(params: {
  issueKey: string;
  projectKey?: string;
  jsmCommentClient?: JsmCommentClient;
}): Promise<{
  checked: boolean;
  driftDetected: boolean;
  commentPosted: boolean;
  divergentSpecs: string[];
  matchedSopTitle?: string;
  reason?: string;
}> {
  const config = await getConfig();
  const issueProject = (params.projectKey ?? params.issueKey.split('-')[0] ?? '').toUpperCase();
  if (
    config.jsmProjectKey &&
    issueProject &&
    issueProject !== config.jsmProjectKey.toUpperCase() &&
    !config.demoModeFallback
  ) {
    return {
      checked: false,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      reason: `Ignored project ${issueProject} (configured: ${config.jsmProjectKey})`,
    };
  }

  const incident = await fetchIncidentByKey(params.issueKey, {
    demoModeFallback: config.demoModeFallback,
  });
  if (!incident) {
    return {
      checked: false,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      reason: `Issue ${params.issueKey} not found`,
    };
  }

  // Idempotency guard: never post duplicate drift comments on the same ticket
  const alreadyAlerted = incident.comments.some(
    (c) =>
      c.body.includes('[SOPPulse Auto-Drift Check]') ||
      c.body.includes('[SOPPulse Controlled CAPA Update]')
  );
  if (alreadyAlerted) {
    return {
      checked: true,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      reason: 'Already alerted or closed via SOPPulse CAPA',
    };
  }

  const { sops } = await fetchConfluenceSops(config.confluenceSpaceKey, {
    demoModeFallback: config.demoModeFallback,
  });
  if (sops.length === 0) {
    return {
      checked: true,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      reason: 'No Confluence SOPs found in configured space',
    };
  }

  let bestSop: SopDocument | null = null;
  let bestScore = 0;
  for (const sop of sops) {
    const score = scoreSopMatch([incident], sop);
    if (score > bestScore) {
      bestScore = score;
      bestSop = sop;
    }
  }

  if (!bestSop || bestScore < 0.35) {
    return {
      checked: true,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      reason: 'No matching Confluence SOP above confidence threshold',
    };
  }

  const trustedText = extractTrustedEvidenceText(incident);
  const sopCorpus = bestSop.sections.map((s) => `${s.heading} ${s.plainText}`).join('\n').toLowerCase();

  const ticketMeasurements = extractTechnicalMeasurements(trustedText);
  const ticketParts = extractPartAndCodeIdentifiers(trustedText);

  const divergentMeasurements = ticketMeasurements.filter(
    (m) => !containsExactToken(sopCorpus, m)
  );
  const divergentParts = ticketParts.filter((p) => !containsExactIdentifier(sopCorpus, p));
  const divergentSpecs = Array.from(new Set([...divergentMeasurements, ...divergentParts]));

  if (divergentSpecs.length === 0) {
    return {
      checked: true,
      driftDetected: false,
      commentPosted: false,
      divergentSpecs: [],
      matchedSopTitle: bestSop.title,
      reason: 'Resolution parameters align with current Confluence SOP',
    };
  }

  const proposals = await getProposals();
  const envId = await getRuntimeEnvId();
  const linkedProposal = proposals.find((p) => p.sopPageId === bestSop!.pageId);
  const commandCenterUrl = buildCommandCenterUrl(
    config.confluenceSpaceKey,
    linkedProposal?.proposalId,
    envId
  );

  const commentPosted = await postDriftAlertCommentToJsm({
    issueKey: incident.key,
    sopTitle: bestSop.title,
    sopVersion: bestSop.version,
    divergentSpecs,
    commandCenterUrl,
    proposalId: linkedProposal?.proposalId,
    client: params.jsmCommentClient,
  });

  if (commentPosted) {
    await appendAuditEntry({
      action: 'DRIFT_ALERT_POSTED',
      actor: 'Jira Resolved Auto-Trigger',
      proposalId: linkedProposal?.proposalId,
      sopPageId: bestSop.pageId,
      sopTitle: bestSop.title,
      details: `Auto-detected drift on resolved ${incident.key} vs ${bestSop.title} v${bestSop.version} (${divergentSpecs.slice(0, 5).join(', ')}). Posted internal alert comment.`,
    });
  }

  return {
    checked: true,
    driftDetected: true,
    commentPosted,
    divergentSpecs,
    matchedSopTitle: bestSop.title,
  };
}
