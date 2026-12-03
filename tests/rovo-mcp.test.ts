import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actionEvaluateDraft,
  actionGenerateDraft,
  actionPublishRevision,
  actionScanDrift,
} from '../src/actions/rovoActions';
import type { LlmJudgeCaller } from '../src/services/evalService';
import { clearMemoryStore, saveConfig } from '../src/storage/proposalStore';

const mockHealthyJudge: LlmJudgeCaller = async (params) => {
  const userText = params.messages.find((m) => m.role === 'user')?.content ?? '';
  const claimIds = Array.from(new Set(Array.from(userText.matchAll(/\b(claim-\d+)\b/g)).map((m) => m[1])));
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

test('P0-1 & P0-5: Rovo/MCP refuses publish on WARN (judgeUnavailable) and returns Command Center link', async () => {
  clearMemoryStore();
  await saveConfig({ demoModeFallback: true });

  // Without a live LLM judge, P0-5 sets judgeUnavailable=true and gateStatus=WARN
  const draftRes = await actionGenerateDraft({
    clusterId: 'OPS-102',
    llmJudgeCaller: async () => null,
  });
  assert.equal(draftRes.faithfulness.judgeUnavailable, true);
  assert.equal(draftRes.faithfulness.gateStatus, 'WARN');
  assert.ok(draftRes.faithfulness.modelUsed.includes('deterministic-only'));

  // P0-1: Rovo/MCP MUST refuse WARN and instruct human review in Command Center
  const pubRes = await actionPublishRevision({
    proposalId: draftRes.proposalId,
    approvedBy: 'Plant Ops via Rovo',
  });
  assert.equal(pubRes.status, 'REJECTED_REQUIRES_HUMAN_REVIEW');
  assert.equal((pubRes as { gateStatus?: string }).gateStatus, 'WARN');
  assert.ok((pubRes as { commandCenterUrl?: string }).commandCenterUrl?.includes('/apps/soppulse'));
  assert.ok((pubRes as { message?: string }).message?.includes('请到 Command Center 人工审核'));
});

test('Rovo Agent & MCP Server actions execute full Scan -> Draft -> Eval -> Publish when Judge PASSES', async () => {
  clearMemoryStore();
  await saveConfig({ demoModeFallback: true });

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
  assert.equal(evalRes.judgeUnavailable, false);

  const pubRes = await actionPublishRevision({
    proposalId: draftRes.proposalId,
    approvedBy: 'Plant Operations Lead (via Rovo Chat)',
    capaId: 'CAPA-2026-PUMP220',
    complianceFramework: 'ISO_9001_IATF_16949',
  });
  assert.equal(pubRes.status, 'PUBLISHED');
  assert.equal((pubRes as { newVersion?: number }).newVersion, (pubRes as { previousVersion?: number }).previousVersion! + 1);
  assert.equal((pubRes as { capaSignOff?: { capaId: string } }).capaSignOff?.capaId, 'CAPA-2026-PUMP220');
});
