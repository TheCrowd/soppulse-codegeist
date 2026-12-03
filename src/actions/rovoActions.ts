import type { ComplianceFramework } from '../types/domain';
import type { LlmJudgeCaller } from '../services/evalService';
import {
  EvalGateRejectedError,
  approveAndPublishProposal,
  generateProposalForTarget,
  reEvaluateProposal,
  runFullDriftScan,
} from '../services/workflowService';

/**
 * Action 1 (Rovo Agent + MCP): scan-incident-drift
 */
export async function actionScanDrift(payload: {
  projectKey?: string;
  spaceKey?: string;
  lookbackDays?: number;
  llmJudgeCaller?: LlmJudgeCaller;
}) {
  const result = await runFullDriftScan({
    triggeredBy: 'ROVO_AGENT',
    projectKey: payload?.projectKey,
    spaceKey: payload?.spaceKey,
    lookbackDays: payload?.lookbackDays,
    actor: 'Rovo / MCP Agent',
    llmJudgeCaller: payload?.llmJudgeCaller,
  });

  return {
    status: 'SUCCESS',
    dataSource: result.dataSource,
    incidentsScanned: result.run.incidentsScanned,
    clustersDetected: result.clusters.length,
    proposals: result.proposals.map((p) => ({
      proposalId: p.proposalId,
      clusterId: p.clusterId,
      equipmentId: p.equipmentId,
      severity: p.severity,
      sopTitle: p.sopTitle,
      status: p.status,
      incidentCount: p.sourceIncidents.length,
      incidentKeys: p.sourceIncidents.map((i) => i.key),
      driftCount: p.driftItems.length,
      faithfulnessScore: p.faithfulness.faithfulnessScore,
      citationCoverage: p.faithfulness.citationCoverage,
      evalGateStatus: p.faithfulness.gateStatus,
      executiveSummary: p.executiveSummary,
    })),
  };
}

/**
 * Action 2 (Rovo Agent + MCP): generate-sop-draft
 */
export async function actionGenerateDraft(payload: {
  clusterId: string;
  sopPageId?: string;
  llmJudgeCaller?: LlmJudgeCaller;
}) {
  const proposal = await generateProposalForTarget({
    clusterIdOrIssueKey: payload.clusterId,
    sopPageId: payload.sopPageId,
    actor: 'Rovo / MCP Agent',
    llmJudgeCaller: payload.llmJudgeCaller,
  });

  return {
    status: 'SUCCESS',
    proposalId: proposal.proposalId,
    sopPageId: proposal.sopPageId,
    sopTitle: proposal.sopTitle,
    sopCurrentVersion: proposal.sopCurrentVersion,
    executiveSummary: proposal.executiveSummary,
    driftItems: proposal.driftItems,
    faithfulness: {
      score: proposal.faithfulness.faithfulnessScore,
      citationCoverage: proposal.faithfulness.citationCoverage,
      gateStatus: proposal.faithfulness.gateStatus,
      judgeUnavailable: proposal.faithfulness.judgeUnavailable,
      modelUsed: proposal.faithfulness.modelUsed,
      supportedClaims: proposal.faithfulness.supportedClaims,
      totalClaims: proposal.faithfulness.totalClaims,
      hallucinationFlags: proposal.faithfulness.hallucinationFlags,
    },
    llmEngine: proposal.llmEngine,
  };
}

/**
 * Action 3 (Rovo Agent + MCP): evaluate-sop-draft
 */
export async function actionEvaluateDraft(payload: {
  proposalId: string;
  llmJudgeCaller?: LlmJudgeCaller;
}) {
  const proposal = await reEvaluateProposal(payload.proposalId, payload.llmJudgeCaller);
  const f = proposal.faithfulness;

  return {
    status: 'SUCCESS',
    proposalId: proposal.proposalId,
    sopTitle: proposal.sopTitle,
    modelUsed: f.modelUsed,
    judgeUnavailable: f.judgeUnavailable,
    faithfulnessScore: f.faithfulnessScore,
    citationCoverage: f.citationCoverage,
    gateStatus: f.gateStatus,
    gateThreshold: f.gateThreshold,
    summary: {
      totalClaims: f.totalClaims,
      supported: f.supportedClaims,
      partiallySupported: f.partiallySupportedClaims,
      unsupported: f.unsupportedClaims,
      contradicted: f.contradictedClaims,
    },
    hallucinationFlags: f.hallucinationFlags,
    claims: f.claims,
  };
}

/**
 * Action 4 (Rovo Agent + MCP): publish-sop-revision
 * Per P0-1: NEVER accepts or passes `forceOverride`. Refuses on BLOCK or WARN and
 * returns a direct Command Center manual review link.
 */
export async function actionPublishRevision(payload: {
  proposalId: string;
  approvedBy?: string;
  approverRole?: string;
  capaId?: string;
  complianceFramework?: ComplianceFramework;
}) {
  try {
    const { proposal, publishedToCloud } = await approveAndPublishProposal({
      proposalId: payload.proposalId,
      channel: 'ROVO_MCP',
      approvedBy: payload.approvedBy ?? 'Supervisor via Rovo/MCP',
      approverRole: payload.approverRole ?? 'Operations & QA Supervisor',
      capaId: payload.capaId,
      complianceFramework: payload.complianceFramework ?? 'ISO_9001_IATF_16949',
      verificationAttestation: true,
    });

    return {
      status: 'PUBLISHED',
      publishedToCloud,
      proposalId: proposal.proposalId,
      capaSignOff: proposal.capaSignOff,
      sopPageId: proposal.sopPageId,
      sopTitle: proposal.sopTitle,
      previousVersion: proposal.sopCurrentVersion,
      newVersion: proposal.sopNewVersion,
      faithfulnessScore: proposal.faithfulness.faithfulnessScore,
      approvedBy: proposal.publishedBy,
      publishedAt: proposal.publishedAt,
      citedIncidents: proposal.sourceIncidents.map((i) => i.key),
    };
  } catch (err) {
    if (err instanceof EvalGateRejectedError) {
      return {
        status: 'REJECTED_REQUIRES_HUMAN_REVIEW',
        gateStatus: err.gateStatus,
        proposalId: payload.proposalId,
        commandCenterUrl: err.commandCenterUrl,
        message: `请到 Command Center 人工审核: ${err.commandCenterUrl} (${err.message})`,
      };
    }
    throw err;
  }
}
