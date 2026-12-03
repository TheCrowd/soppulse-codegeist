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
import { evaluateSopDraftFaithfulness, type LlmJudgeCaller } from './evalService';
import { fetchClosedJsmIncidents, fetchIncidentByKey } from './jsmService';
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

export function buildCommandCenterUrl(spaceKey: string, proposalId?: string): string {
  const base = `/wiki/spaces/${encodeURIComponent(spaceKey)}/apps/soppulse`;
  return proposalId ? `${base}?proposalId=${encodeURIComponent(proposalId)}` : base;
}

export async function runFullDriftScan(params: {
  triggeredBy: ScanRunRecord['triggeredBy'];
  projectKey?: string;
  spaceKey?: string;
  lookbackDays?: number;
  actor?: string;
  jobId?: string;
  llmJudgeCaller?: LlmJudgeCaller;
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
      `Parallel drafting ${clusters.length} SOP revisions with Claude Haiku 5.5...`,
      { incidentsScanned: jsmRes.incidents.length, clustersFound: clusters.length }
    );

    let evaluatedCount = 0;
    const processed = await Promise.all(
      clusters.map(async (cluster) => {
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
              Math.min(92, 65 + Math.round(((evaluatedCount + 0.5) / Math.max(1, clusters.length)) * 28)),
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
      })
    );

    const updatedProposals: SopProposal[] = processed.filter(
      (p): p is SopProposal => p !== null
    );

    await saveProposals(updatedProposals);

    run.status = 'COMPLETED';
    run.completedAt = new Date().toISOString();
    run.incidentsScanned = jsmRes.incidents.length;
    run.clustersFound = clusters.length;
    run.proposalsCreated = updatedProposals.filter((p) => p.status === 'PENDING_REVIEW').length;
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

/**
 * Generates or refreshes a proposal for a specific cluster ID or single JSM issue key.
 */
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

  // Check if target matches an existing cluster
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

  // If user passed an individual JSM ticket not yet clustered, create a single-ticket cluster
  if (!targetCluster) {
    const incident = await fetchIncidentByKey(params.clusterIdOrIssueKey, {
      demoModeFallback: config.demoModeFallback,
    });
    if (!incident) {
      throw new Error(`No incident cluster or JSM issue found matching "${params.clusterIdOrIssueKey}"`);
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

/**
 * Re-runs Claim-Level Faithfulness Evaluation on an existing proposal.
 */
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

/**
 * Human-in-the-Loop Inline Section Edit: allows an operations supervisor to refine a proposed
 * SOP section right inside the Diff Workbench, immediately recomputes the section diff and
 * re-runs the Faithfulness Eval Gate (Claude Sonnet 5.5 Judge + deterministic guardrail).
 */
export async function updateProposalSectionText(params: {
  proposalId: string;
  sectionHeading: string;
  proposedText: string;
  editedBy?: string;
  llmJudgeCaller?: LlmJudgeCaller;
}): Promise<SopProposal> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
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
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Edited section "${params.sectionHeading}" & re-evaluated faithfulness: ${faithfulness.faithfulnessScore}% (${faithfulness.gateStatus}).`,
  });

  return updated;
}

/**
 * One-Click Controlled CAPA Supervisor Publish:
 * - P0-1: Rovo/MCP channel (`ROVO_MCP`) rejects BOTH `BLOCK` and `WARN` unconditionally (no override)
 *   and returns a Command Center link for human review. UI channel (`UI`) only allows `forceOverride`
 *   when backed by an authenticated Atlassian user identity (`actorAccountId`).
 * - P1-8: Enforces optimistic concurrency (`SOP_VERSION_CONFLICT`) before writing to Confluence.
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
}): Promise<{ proposal: SopProposal; publishedToCloud: boolean }> {
  const proposal = await getProposalById(params.proposalId);
  if (!proposal) {
    throw new Error(`Proposal "${params.proposalId}" not found`);
  }

  const config = await getConfig();
  const channel = params.channel ?? 'UI';
  const gateStatus = proposal.faithfulness.gateStatus;
  const commandCenterUrl = buildCommandCenterUrl(config.confluenceSpaceKey, proposal.proposalId);

  // P0-1: Strict non-bypassable gate for Rovo/MCP agents
  if (channel === 'ROVO_MCP') {
    if (params.forceOverride) {
      throw new EvalGateRejectedError(
        `Rovo/MCP channel is not permitted to override the Faithfulness Eval Gate. 请到 Command Center 人工审核: ${commandCenterUrl}`,
        gateStatus,
        commandCenterUrl
      );
    }
    if (gateStatus === 'BLOCK' || gateStatus === 'WARN') {
      throw new EvalGateRejectedError(
        `Publish refused for Rovo/MCP because Faithfulness Eval Gate is ${gateStatus} (${proposal.faithfulness.faithfulnessScore}%${proposal.faithfulness.judgeUnavailable ? ', deterministic-only' : ''}). 请到 Command Center 人工审核: ${commandCenterUrl}`,
        gateStatus,
        commandCenterUrl
      );
    }
  } else {
    // UI channel: BLOCK requires explicit forceOverride AND a valid authenticated user identity
    const hasAuthenticatedUser = Boolean(params.actorAccountId?.trim());
    if (gateStatus === 'BLOCK') {
      if (!params.forceOverride || !hasAuthenticatedUser) {
        throw new EvalGateRejectedError(
          `Publish blocked by Faithfulness Eval Gate (${proposal.faithfulness.faithfulnessScore}%, ${proposal.faithfulness.contradictedClaims} contradicted claim(s)). Override requires an authenticated supervisor session in SOPPulse Command Center: ${commandCenterUrl}`,
          gateStatus,
          commandCenterUrl
        );
      }
    }
  }

  const approvedBy = params.approvedBy?.trim() || 'Operations Supervisor';
  const approverRole = params.approverRole?.trim() || 'Plant Reliability & QA Lead';
  const publishedAt = new Date().toISOString();
  const defaultCapaId = `CAPA-2026-${proposal.equipmentId.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase()}`;
  const capaId = params.capaId?.trim() || defaultCapaId;
  const framework: ComplianceFramework = params.complianceFramework ?? 'ISO_9001_IATF_16949';

  const capaSignOff: CapaSignOff = {
    capaId,
    framework,
    approverName: approvedBy,
    approverRole,
    verificationAttestation: params.verificationAttestation ?? true,
    signedAt: publishedAt,
  };

  // Rebuild final Storage HTML with actual CAPA sign-off metadata in the Audit Trail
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
        approverRole,
        publishedAt,
      })
    : proposal.proposedStorageHtml;

  const publishRes = await publishConfluenceSopUpdate({
    pageId: proposal.sopPageId,
    title: proposal.sopTitle,
    newStorageHtml: finalHtml,
    currentVersion: proposal.sopCurrentVersion,
    versionMessage: `SOPPulse Controlled CAPA (${capaSignOff.capaId} | ${capaSignOff.framework}): Faithfulness ${proposal.faithfulness.faithfulnessScore}% | Signed: ${approvedBy} | Sources: ${proposal.sourceIncidents.map((i) => i.key).join(', ')}`,
    demoModeFallback: config.demoModeFallback,
    client: params.confluenceClient,
  });

  const updated: SopProposal = {
    ...proposal,
    status: 'PUBLISHED',
    sopNewVersion: publishRes.newVersion,
    publishedAt,
    publishedBy: approvedBy,
    capaSignOff,
    proposedStorageHtml: finalHtml,
    updatedAt: publishedAt,
  };
  await upsertProposal(updated);

  await appendAuditEntry({
    action: 'SOP_PUBLISHED',
    actor: `${approvedBy} (${approverRole})`,
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `[${capaSignOff.capaId} • ${capaSignOff.framework}] Published ${updated.sopTitle} v${publishRes.newVersion} (${publishRes.publishedToCloud ? 'Confluence Cloud' : 'Sandbox'}) | Faithfulness ${updated.faithfulness.faithfulnessScore}%.`,
  });

  return { proposal: updated, publishedToCloud: publishRes.publishedToCloud };
}

export async function rejectProposal(params: {
  proposalId: string;
  reason?: string;
  rejectedBy?: string;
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
    proposalId: updated.proposalId,
    sopPageId: updated.sopPageId,
    sopTitle: updated.sopTitle,
    details: `Rejected draft: ${updated.rejectionReason}`,
  });

  return updated;
}

/**
 * Returns full Command Center dashboard state (auto-runs initial scan if store is empty).
 */
export async function getDashboardSnapshot(): Promise<DashboardSnapshot> {
  const config = await getConfig();
  let proposals = await getProposals();
  let clusters = await getClusters();
  let dataSource: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX' = 'DEMO_SANDBOX';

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

  const activeDriftAlerts = proposals.filter((p) => p.status === 'PENDING_REVIEW').length;
  const publishedHeals = proposals.filter((p) => p.status === 'PUBLISHED').length;
  const meanFaithfulnessScore =
    proposals.length > 0
      ? Math.round(
          proposals.reduce((sum, p) => sum + p.faithfulness.faithfulnessScore, 0) / proposals.length
        )
      : 100;
  const incidentsAnalyzed = recentRuns[0]?.incidentsScanned ?? 18;
  const estimatedHoursSaved = Number(
    (proposals.reduce((sum, p) => sum + p.sourceIncidents.length, 0) * 1.4).toFixed(1)
  );

  return {
    config,
    proposals,
    clusters,
    sops: confRes.sops,
    recentRuns,
    auditLog,
    activeJob,
    metrics: {
      activeDriftAlerts,
      publishedHeals,
      meanFaithfulnessScore,
      incidentsAnalyzed,
      estimatedHoursSaved,
    },
    dataSource,
  };
}

/**
 * Returns contextual SOP drift info for a single JSM issue (used by JSM Issue Panel).
 */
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
