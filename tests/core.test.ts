import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSectionDiff, extractCitations } from '../src/services/diffService';
import {
  SopVersionConflictError,
  applySectionPatchesToStorageHtml,
  fetchConfluenceSops,
  getSeedSops,
  parseSopSections,
  publishConfluenceSopUpdate,
} from '../src/services/confluenceService';
import { fetchClosedJsmIncidents } from '../src/services/jsmService';
import { clusterIncidentsAndMatchSops } from '../src/services/clusteringService';
import {
  containsExactToken,
  evaluateSopDraftFaithfulness,
  extractBareMultiDigitNumbers,
  extractTechnicalMeasurements,
  type LlmJudgeCaller,
} from '../src/services/evalService';
import { selectBestModelForTier } from '../src/services/llmProvider';
import {
  EvalGateRejectedError,
  approveAndPublishProposal,
  getIssueDriftContext,
  runFullDriftScan,
  updateProposalSectionText,
} from '../src/services/workflowService';
import { clearMemoryStore, getConfig, saveConfig } from '../src/storage/proposalStore';
import { SEED_INCIDENTS } from '../scripts/seed-dataset';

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
        reasoning: 'Verified against cited JSM tickets.',
      })),
    }),
  };
};

test('diffService extracts inline JSM citations and computes accurate diffs', () => {
  const diff = computeSectionDiff(
    '2. Thermal Thresholds',
    'Trigger cooldown at 72 C.\nVerify chiller below 24 C.',
    'Trigger cooldown at 62 C [OPS-101][OPS-104].\nVerify chiller below 24 C.'
  );
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.addedCount, 1);
  assert.equal(diff.removedCount, 1);
  assert.deepEqual(extractCitations('Updated threshold [OPS-101][OPS-104]'), ['OPS-101', 'OPS-104']);
});

test('confluenceService parses sections and patches surgically while appending audit trail', async () => {
  const sops = await getSeedSops();
  const cncSop = sops[0];
  assert.ok(cncSop.sections.length >= 4);

  const patched = applySectionPatchesToStorageHtml(
    cncSop,
    new Map([['2. Thermal Thresholds & Inspection', 'Cooldown threshold is now 62 C [OPS-101].']]),
    {
      proposalId: 'prop-test-1',
      faithfulnessScore: 100,
      sourceIncidentKeys: ['OPS-101', 'OPS-104'],
      approvedBy: 'Plant Supervisor',
      publishedAt: '2026-12-02T00:00:00Z',
    }
  );

  assert.ok(patched.includes('Cooldown threshold is now 62 C [OPS-101].'));
  assert.ok(patched.includes('SOPPulse Revision Audit Trail'));
  assert.ok(patched.includes('OPS-101, OPS-104'));
  const reparsed = parseSopSections(patched);
  assert.ok(reparsed.some((s) => s.heading.includes('Purpose')));
});

test('clusteringService identifies all 3 recurring industrial clusters and rejects noise tickets', async () => {
  const sops = await getSeedSops();
  const clusters = clusterIncidentsAndMatchSops(SEED_INCIDENTS, sops, 2);

  assert.equal(clusters.length, 3);
  const equipmentIds = clusters.map((c) => c.equipmentId).sort();
  assert.deepEqual(equipmentIds, ['CNC-5X-400', 'PLC-S7-1500', 'PUMP-CL-220']);
  assert.ok(clusters.every((c) => c.matchConfidence >= 0.65));
});

test('P0-2: exact token boundary prevents substring collisions (5 sec vs 15 sec, 2 bar vs 1.2 bar, v4.2 vs v4.21)', () => {
  assert.equal(containsExactToken('hold stop for 15 sec before run', '5 sec'), false);
  assert.equal(containsExactToken('hold stop for 15 sec before run', '15 sec'), true);
  assert.equal(containsExactToken('differential pressure below 1.2 bar.', '2 bar'), false);
  assert.equal(containsExactToken('differential pressure below 1.2 bar.', '1.2 bar'), true);
  assert.equal(containsExactToken('upgrade controller to firmware v4.21 today', 'v4.2'), false);
  assert.equal(containsExactToken('upgrade controller to firmware v4.2.', 'v4.2'), true);
});

test('P0-3: extracts %, MPa, kPa, kN, N·m/N-m, ft-lb, ms, mA, mV, °F and bare >=2-digit numbers (excluding step numbers)', () => {
  const text =
    'Step 12: Verify 85% output at 18.5 MPa, 18500 kPa, 120 kN, 45 ft-lb, 61 N·m, 35 ms, 420 mA, 2400 mV, 135 °F across 240 cycles [OPS-501].';
  const units = extractTechnicalMeasurements(text);
  for (const expected of ['85%', '18.5 mpa', '18500 kpa', '120 kn', '45 ft-lb', '61 nm', '35 ms', '420 ma', '2400 mv', '135 f']) {
    assert.ok(units.includes(expected), `Expected unit "${expected}" in ${JSON.stringify(units)}`);
  }
  const bare = extractBareMultiDigitNumbers(text);
  assert.deepEqual(bare, ['240']);
});

test('P0-4: removing LOTO or critical safety directive triggers UNSUPPORTED safety-step removal and BLOCK', async () => {
  const pumpIncidents = SEED_INCIDENTS.filter((i) => i.equipmentId === 'PUMP-CL-220');
  const unsafeDiff = computeSectionDiff(
    '3. Reassembly & Torque Specification',
    'Step 1: Isolate pump breaker LOTO-220 and bleed residual line pressure to 0 bar.\nStep 2: Tighten bolts to 28 Nm.',
    'Step 1: Install Viton FKM-75 (#OR-220-VT) and torque manifold bolts to 34 Nm [OPS-102].'
  );

  const report = await evaluateSopDraftFaithfulness({
    proposalId: 'prop-loto-removal',
    sectionDiffs: [unsafeDiff],
    sourceIncidents: pumpIncidents,
    enableLlmJudge: false,
  });

  assert.equal(report.gateStatus, 'BLOCK');
  assert.ok(
    report.claims.some(
      (c) => c.verdict === 'UNSUPPORTED' && c.reasoning.includes('safety-step removal')
    )
  );
});

test('P0-5: LLM judge failure or malformed JSON sets judgeUnavailable=true, deterministic-only, and at least WARN', async () => {
  const cncIncidents = SEED_INCIDENTS.filter((i) => i.equipmentId === 'CNC-5X-400');
  const groundedDiff = computeSectionDiff(
    '2. Thermal Thresholds & Inspection',
    'Trigger manual cooldown if bearing temperature exceeds 72 C.',
    'Trigger manual cooldown at 62 C for Ti-6Al-4V batches and verify MF-400 flowmeter >= 18 L/min [OPS-101][OPS-104].'
  );

  const nullJudgeReport = await evaluateSopDraftFaithfulness({
    proposalId: 'prop-judge-null',
    sectionDiffs: [groundedDiff],
    sourceIncidents: cncIncidents,
    enableLlmJudge: true,
    llmJudgeCaller: async () => null,
  });
  assert.equal(nullJudgeReport.judgeUnavailable, true);
  assert.equal(nullJudgeReport.gateStatus, 'WARN');
  assert.ok(nullJudgeReport.modelUsed.includes('deterministic-only'));

  const badJsonReport = await evaluateSopDraftFaithfulness({
    proposalId: 'prop-judge-badjson',
    sectionDiffs: [groundedDiff],
    sourceIncidents: cncIncidents,
    enableLlmJudge: true,
    llmJudgeCaller: async () => ({
      text: 'not-valid-json{{{',
      modelId: 'claude-sonnet-5-5',
      engine: 'forge-llm:claude-sonnet-5-5',
    }),
  });
  assert.equal(badJsonReport.judgeUnavailable, true);
  assert.equal(badJsonReport.gateStatus, 'WARN');
  assert.ok(badJsonReport.modelUsed.includes('deterministic-only'));
});

test('P0-6: demoModeFallback defaults to false and Confluence/JSM/Publish errors throw instead of silently faking demo data', async () => {
  clearMemoryStore();
  const cfg = await getConfig();
  assert.equal(cfg.demoModeFallback, false);

  await assert.rejects(() => fetchConfluenceSops('SOP', { demoModeFallback: false }));
  await assert.rejects(() =>
    fetchClosedJsmIncidents({ projectKey: 'SOP', lookbackDays: 30, demoModeFallback: false })
  );
  await assert.rejects(() =>
    publishConfluenceSopUpdate({
      pageId: 'sop-page-101',
      title: 'SOP-101',
      newStorageHtml: '<p>Test</p>',
      currentVersion: 4,
      versionMessage: 'Test',
      demoModeFallback: false,
    })
  );
});

test('P1-8: publishConfluenceSopUpdate throws SOP_VERSION_CONFLICT on concurrent edit instead of overwriting', async () => {
  await assert.rejects(
    () =>
      publishConfluenceSopUpdate({
        pageId: '753891',
        title: 'SOP-101: CNC-5X-400',
        newStorageHtml: '<p>Patched</p>',
        currentVersion: 4,
        versionMessage: 'CAPA update',
        demoModeFallback: false,
        client: {
          getPageVersion: async () => 5, // Someone edited v4 -> v5 concurrently
          updatePage: async () => {
            throw new Error('updatePage must NOT be called when version conflicts');
          },
        },
      }),
    (err: unknown) =>
      err instanceof SopVersionConflictError &&
      err.code === 'SOP_VERSION_CONFLICT' &&
      err.expectedVersion === 4 &&
      err.actualVersion === 5
  );
});

test('P0-1 & workflowService: UI channel requires authenticated accountId for override; grounded CAPA publish succeeds', async () => {
  clearMemoryStore();
  await saveConfig({ demoModeFallback: true });
  const scan = await runFullDriftScan({
    triggeredBy: 'MANUAL_UI',
    actor: 'Unit Test',
    llmJudgeCaller: mockHealthyJudge,
  });

  assert.equal(scan.clusters.length, 3);
  assert.equal(scan.proposals.length, 3);
  assert.ok(scan.proposals.every((p) => p.faithfulness.gateStatus === 'PASS'));

  const target = scan.proposals[0];
  const pub = await approveAndPublishProposal({
    proposalId: target.proposalId,
    channel: 'UI',
    actorAccountId: '712020:supervisor-1',
    approvedBy: 'QA Ops Manager',
    approverRole: 'Plant Quality Director',
    capaId: 'CAPA-2026-CNC400',
    complianceFramework: 'ISO_9001_IATF_16949',
    verificationAttestation: true,
  });
  assert.equal(pub.proposal.status, 'PUBLISHED');
  assert.equal(pub.proposal.sopNewVersion, target.sopCurrentVersion + 1);
  assert.equal(pub.proposal.capaSignOff?.capaId, 'CAPA-2026-CNC400');

  // Inject bad edit -> BLOCK -> UI without valid actorAccountId cannot override
  const pumpProp = scan.proposals.find((p) => p.equipmentId === 'PUMP-CL-220')!;
  const targetSection = pumpProp.sectionDiffs.find((s) => s.hasChanges)!;
  const badEdit = await updateProposalSectionText({
    proposalId: pumpProp.proposalId,
    sectionHeading: targetSection.sectionHeading,
    proposedText: 'Install Viton FKM-75 (#OR-220-VT) and torque bolts to 99 Nm [OPS-102].',
    editedBy: 'Test Supervisor',
    llmJudgeCaller: mockHealthyJudge,
  });
  assert.equal(badEdit.faithfulness.gateStatus, 'BLOCK');

  await assert.rejects(
    () =>
      approveAndPublishProposal({
        proposalId: pumpProp.proposalId,
        channel: 'UI',
        forceOverride: true, // Missing actorAccountId!
      }),
    (err: unknown) => err instanceof EvalGateRejectedError
  );

  // Valid authenticated UI supervisor CAN override BLOCK explicitly
  const overridden = await approveAndPublishProposal({
    proposalId: pumpProp.proposalId,
    channel: 'UI',
    actorAccountId: '712020:qa-director',
    approvedBy: 'QA Director',
    forceOverride: true,
  });
  assert.equal(overridden.proposal.status, 'PUBLISHED');

  const issueCtx = await getIssueDriftContext('OPS-101');
  assert.equal(issueCtx.incident?.key, 'OPS-101');
  assert.ok(issueCtx.matchedSop?.title.includes('SOP-101'));
});

test('llmProvider dynamically selects newest ACTIVE Claude 5.5 tier (Haiku Drafter + Sonnet Judge)', () => {
  const activeCatalog = [
    'claude-haiku-4-5-20251001',
    'claude-haiku-5-5',
    'claude-sonnet-4-6',
    'claude-sonnet-5',
    'claude-sonnet-5-5',
    'claude-opus-5-5',
  ];

  assert.equal(selectBestModelForTier(activeCatalog, 'haiku'), 'claude-haiku-5-5');
  assert.equal(selectBestModelForTier(activeCatalog, 'sonnet'), 'claude-sonnet-5-5');
  assert.equal(selectBestModelForTier(activeCatalog, 'opus'), 'claude-opus-5-5');
});

test('clusteringService generalizes to medical devices without hyphenated equipment IDs', () => {
  const medSops = [
    {
      pageId: 'med-sop-1',
      spaceKey: 'MED',
      title: 'Infusion Pump Occlusion Sensor Calibration Procedure',
      version: 2,
      equipmentTags: [],
      updatedAt: '2026-01-01T00:00:00Z',
      rawStorageHtml: '<h2>Calibration</h2><p>Set occlusion pressure alarm to 800 mmHg.</p>',
      sections: [
        {
          id: 's1',
          heading: 'Calibration',
          level: 2,
          html: '<p>Set occlusion pressure alarm to 800 mmHg.</p>',
          plainText: 'Set occlusion pressure alarm to 800 mmHg.',
        },
      ],
    },
  ];

  const medIncidents = [
    {
      id: 'm1',
      key: 'MED-1',
      summary: 'Infusion pump false occlusion alarm triggered during pediatric drip',
      description: 'Occlusion sensor tripped early in Ward 4.',
      resolutionNotes:
        'Recalibrated occlusion pressure sensor threshold to 650 mmHg and flushed cassette line.',
      comments: [],
      equipmentId: 'UNCLASSIFIED-ASSET',
      component: 'Infusion Pumps',
      labels: ['ward-4'],
      severity: 'CRITICAL' as const,
      status: 'Closed',
      closedAt: '2026-11-20T10:00:00Z',
      assignee: 'BioMed Eng',
    },
    {
      id: 'm2',
      key: 'MED-2',
      summary: 'Infusion pump occlusion alarm repeated after cassette swap',
      description: 'Same false occlusion sensor halt during pediatric infusion.',
      resolutionNotes: 'Adjusted occlusion pressure alarm to 650 mmHg per BioMed directive.',
      comments: [],
      equipmentId: 'UNCLASSIFIED-ASSET',
      component: 'Infusion Pumps',
      labels: ['ward-4'],
      severity: 'HIGH' as const,
      status: 'Closed',
      closedAt: '2026-11-24T12:00:00Z',
      assignee: 'BioMed Eng',
    },
  ];

  const clusters = clusterIncidentsAndMatchSops(medIncidents, medSops, 2);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].matchedSopPageId, 'med-sop-1');
  assert.equal(clusters[0].frequency, 2);
});
