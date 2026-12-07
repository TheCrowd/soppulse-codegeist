import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actionEvaluateDraft,
  actionGenerateDraft,
  actionPublishRevision,
  actionScanDrift,
} from '../src/actions/rovoActions';
import type { LlmJudgeCaller } from '../src/services/evalService';
import {
  clearMemoryStore,
  getProposalById,
  saveConfig,
  saveRuntimeEnvId,
} from '../src/storage/proposalStore';

const mockHealthyJudge: LlmJudgeCaller = async (params) => {
  const userText = params.messages.find((m) => m.role === 'user')?.content ?? '';
  const claimIds = Array.from(
    new Set(Array.from(userText.matchAll(/\b(claim-\d+)\b/g)).map((m) => m[1]))
  );
  return {
    modelId: 'claude-sonnet-5-5',
    engine: 'forge-llm:claude-sonnet-5-5 (Test Mock)',
    text: JSON.stringify({
      verdicts: claimIds.map((claimId) => ({
        claimId,
        verdict: 'SUPPORTED',
        reasoning: 'Verified against source JSM tickets.',
      })),
    }),
  };
};

test('P0-1 & P0-5: Rovo/MCP refuses submission on WARN (judgeUnavailable) and returns Command Center link', async () => {
  clearMemoryStore();
  await saveConfig({ demoModeFallback: true });

  const draftRes = await actionGenerateDraft({
    clusterId: 'OPS-102',
    llmJudgeCaller: async () => null,
  });
  assert.equal(draftRes.faithfulness.judgeUnavailable, true);
  assert.equal(draftRes.faithfulness.gateStatus, 'WARN');
  assert.ok(draftRes.faithfulness.modelUsed.includes('deterministic-only'));

  const pubRes = await actionPublishRevision({
    proposalId: draftRes.proposalId,
    requestedBy: 'Plant Ops via Rovo',
  });
  assert.equal(pubRes.status, 'REJECTED_REQUIRES_HUMAN_REVIEW');
  assert.equal((pubRes as { gateStatus?: string }).gateStatus, 'WARN');
  assert.ok(
    (pubRes as { commandCenterUrl?: string }).commandCenterUrl?.includes(
      '/apps/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7'
    )
  );
  assert.ok(
    (pubRes as { message?: string }).message?.includes('Manual supervisor review required in SOPPulse Command Center')
  );
});

test('Opus New Issue #1: Rovo/MCP on PASS transitions proposal to AWAITING_CAPA_SIGN_OFF (NEVER self-signs CAPA or publishes)', async () => {
  clearMemoryStore();
  await saveConfig({ demoModeFallback: true });
  await saveRuntimeEnvId('fc5e63ea-42c8-4e8c-9469-f41c6c13e8ba');

  const scanRes = await actionScanDrift({
    projectKey: 'OPS',
    spaceKey: 'SOP',
    lookbackDays: 30,
    llmJudgeCaller: mockHealthyJudge,
  });
  assert.equal(scanRes.status, 'SUCCESS');
  assert.equal(scanRes.clustersDetected, 3);
  assert.equal(scanRes.proposals.length, 3);
  assert.ok(scanRes.proposals.every((p) => p.evalGateStatus === 'PASS'));

  const draftRes = await actionGenerateDraft({
    clusterId: 'OPS-102',
    llmJudgeCaller: mockHealthyJudge,
  });
  assert.equal(draftRes.status, 'SUCCESS');
  assert.ok(draftRes.sopTitle.includes('SOP-202'));
  assert.equal(draftRes.faithfulness.gateStatus, 'PASS');
  assert.equal(draftRes.faithfulness.judgeUnavailable, false);

  const evalRes = await actionEvaluateDraft({
    proposalId: draftRes.proposalId,
    llmJudgeCaller: mockHealthyJudge,
  });
  assert.equal(evalRes.status, 'SUCCESS');
  assert.equal(evalRes.faithfulnessScore, 100);
  assert.equal(evalRes.citationCoverage, 100);

  // Even on PASS, Rovo/MCP CANNOT sign CAPA or publish — only queues for human supervisor in Command Center!
  const subRes = await actionPublishRevision({
    proposalId: draftRes.proposalId,
    requestedBy: 'Plant Operations Lead (via Rovo Chat)',
  });
  assert.equal(subRes.status, 'AWAITING_CAPA_SIGN_OFF');
  assert.ok(
    (subRes as { commandCenterUrl?: string }).commandCenterUrl?.includes(
      '/apps/7714c6a8-9cc3-49b9-9c79-46a5d3ccc1b7/fc5e63ea-42c8-4e8c-9469-f41c6c13e8ba/soppulse'
    )
  );

  const stored = await getProposalById(draftRes.proposalId);
  assert.equal(stored?.status, 'AWAITING_CAPA_SIGN_OFF');
  assert.equal(stored?.capaSignOff, undefined);
});
