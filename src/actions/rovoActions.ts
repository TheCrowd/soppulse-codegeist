import { Queue } from '@forge/events';
import type { LlmJudgeCaller } from '../services/evalService';
import {
  EvalGateRejectedError,
  ProposalStateError,
  fastScanClustersForAgent,
  generateProposalForTarget,
  reEvaluateProposal,
  runFullDriftScan,
  submitProposalForSupervisorApproval,
} from '../services/workflowService';

const agentPipelineQueue = new Queue({ key: 'soppulse-pipeline-queue' });

/**
 * Action 1 (Rovo Agent + MCP): scan-incident-drift
 * Fast-path (<2s) for live Rovo/MCP calls: returns cached evaluated proposals immediately or
 * returns detected clusters immediately while offloading Haiku/Sonnet drafting to @forge/events
 * so interactive Rovo calls never hit the ~20s synchronous action timeout.
 */
export async function actionScanDrift(payload: {
  projectKey?: string;
  spaceKey?: string;
  lookbackDays?: number;
  llmJudgeCaller?: LlmJudgeCaller;
}) {
  // Deterministic inline path when unit/integration tests supply a mock LLM judge caller
  if (payload?.llmJudgeCaller) {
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
        judgeUnavailable: p.faithfulness.judgeUnavailable,
        executiveSummary: p.executiveSummary,
      })),
    };
  }

  const fast = await fastScanClustersForAgent({
    projectKey: payload?.projectKey,
    spaceKey: payload?.spaceKey,
    lookbackDays: payload?.lookbackDays,
  });

  if (fast.needsAsyncDrafting) {
    let queued = false;
    try {
      await agentPipelineQueue.push({
        body: {
          jobId: `rovo-job-${Date.now()}`,
          jobType: 'FULL_DRIFT_SCAN',
          triggeredBy: 'ROVO_AGENT',
          projectKey: fast.projectKey,
          spaceKey: fast.spaceKey,
          lookbackDays: fast.lookbackDays,
          actor: 'Rovo / MCP Agent (Async Queue)',
        },
      });
      queued = true;
    } catch {
      queued = false;
    }

    if (queued) {
      return {
        status: 'CLUSTERS_DETECTED_DRAFTING_QUEUED',
        dataSource: fast.dataSource,
        projectKey: fast.projectKey,
        spaceKey: fast.spaceKey,
        incidentsScanned: fast.incidentsScanned,
        clustersDetected: fast.clusters.length,
        message: `Detected ${fast.clusters.length} recurring SOP drift clusters across ${fast.incidentsScanned} closed ${fast.projectKey} incidents. Queued Claude Haiku 5.5 drafting & Claude Sonnet 5.5 faithfulness evaluation on Forge Async Events (~20s). Re-run scan in ~20s for full evaluated proposals or call generate-sop-draft on any clusterId now.`,
        detectedClusters: fast.clusters.map((c) => ({
          clusterId: c.clusterId,
          equipmentId: c.equipmentId,
          severity: c.severity,
          frequency: c.frequency,
          incidentKeys: c.incidentKeys,
          matchedSopPageId: c.matchedSopPageId,
          matchedSopTitle: c.matchedSopTitle,
          rootCauseSummary: c.rootCauseSummary,
        })),
        proposals: fast.existingProposals.map((p) => ({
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
          judgeUnavailable: p.faithfulness.judgeUnavailable,
          executiveSummary: p.executiveSummary,
        })),
      };
    }

    // Local non-Forge fallback when queue push isn't available (e.g. local tests without llmJudgeCaller)
    const result = await runFullDriftScan({
      triggeredBy: 'ROVO_AGENT',
      projectKey: fast.projectKey,
      spaceKey: fast.spaceKey,
      lookbackDays: fast.lookbackDays,
      actor: 'Rovo / MCP Agent',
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
        judgeUnavailable: p.faithfulness.judgeUnavailable,
        executiveSummary: p.executiveSummary,
      })),
    };
  }

  return {
    status: 'SUCCESS',
    dataSource: fast.dataSource,
    projectKey: fast.projectKey,
    spaceKey: fast.spaceKey,
    incidentsScanned: fast.incidentsScanned,
    clustersDetected: fast.clusters.length,
    proposals: fast.existingProposals.map((p) => ({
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
      judgeUnavailable: p.faithfulness.judgeUnavailable,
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
 *
 * Security & CAPA Compliance Rule (Opus P0-1 & New Issue #1):
 * - AI agents NEVER sign CAPA or directly publish to Confluence.
 * - On BLOCK or WARN: refuses and returns Command Center link for human review.
 * - On PASS: transitions proposal to `AWAITING_CAPA_SIGN_OFF` and returns the direct
 *   Command Center link for an authenticated human supervisor to complete CAPA sign-off.
 */
export async function actionPublishRevision(payload: {
  proposalId: string;
  requestedBy?: string;
}) {
  try {
    const { proposal, commandCenterUrl } = await submitProposalForSupervisorApproval({
      proposalId: payload.proposalId,
      requestedBy: payload.requestedBy ?? 'SOPPulse Rovo/MCP Agent',
    });

    return {
      status: 'AWAITING_CAPA_SIGN_OFF',
      proposalId: proposal.proposalId,
      sopPageId: proposal.sopPageId,
      sopTitle: proposal.sopTitle,
      currentVersion: proposal.sopCurrentVersion,
      faithfulnessScore: proposal.faithfulness.faithfulnessScore,
      evalGateStatus: proposal.faithfulness.gateStatus,
      commandCenterUrl,
      message: `Draft passed Faithfulness Eval (${proposal.faithfulness.faithfulnessScore}% PASS) and is queued for human CAPA electronic sign-off. AI agents cannot sign CAPA — please review and sign off in SOPPulse Command Center: ${commandCenterUrl}`,
    };
  } catch (err) {
    if (err instanceof EvalGateRejectedError) {
      return {
        status: 'REJECTED_REQUIRES_HUMAN_REVIEW',
        gateStatus: err.gateStatus,
        proposalId: payload.proposalId,
        commandCenterUrl: err.commandCenterUrl,
        message: `Manual supervisor review required in SOPPulse Command Center: ${err.commandCenterUrl} (${err.message})`,
      };
    }
    if (err instanceof ProposalStateError) {
      return {
        status: 'REJECTED_INVALID_STATE',
        proposalId: payload.proposalId,
        currentStatus: err.currentStatus,
        message: err.message,
      };
    }
    throw err;
  }
}
