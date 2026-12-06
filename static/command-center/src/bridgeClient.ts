import type {
  ActiveScanJob,
  AppConfig,
  ComplianceFramework,
  DashboardSnapshot,
  FaithfulnessReport,
  IssueDriftContext,
  SopProposal,
} from './types';

function isInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

async function invokeForge<T = unknown>(fnKey: string, payload?: object): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  return (await invoke(fnKey, payload as Record<string, unknown> | undefined)) as T;
}

export interface ForgeSurfaceContext {
  surface: 'CONFLUENCE_COMMAND_CENTER' | 'JSM_ISSUE_PANEL';
  issueKey?: string;
  isForgeRuntime: boolean;
}

/**
 * Detects whether the UI is running inside Atlassian Forge (Confluence vs JSM)
 * or in local standalone browser preview mode.
 */
export async function detectSurfaceContext(): Promise<ForgeSurfaceContext> {
  if (isInIframe()) {
    try {
      const { view } = await import('@forge/bridge');
      const ctx = (await view.getContext()) as {
        moduleKey?: string;
        extension?: { issue?: { key?: string } };
      };
      if (ctx && ctx.moduleKey) {
        return {
          surface:
            ctx.moduleKey === 'soppulse-jsm-drift-panel'
              ? 'JSM_ISSUE_PANEL'
              : 'CONFLUENCE_COMMAND_CENTER',
          issueKey: ctx.extension?.issue?.key,
          isForgeRuntime: true,
        };
      }
    } catch {
      // Standalone browser preview fallback
    }
  }

  const params = new URLSearchParams(window.location.search);
  const isJsmPreview = params.get('mode') === 'jsm';
  return {
    surface: isJsmPreview ? 'JSM_ISSUE_PANEL' : 'CONFLUENCE_COMMAND_CENTER',
    issueKey: params.get('issueKey') || 'OPS-101',
    isForgeRuntime: false,
  };
}

// Local preview snapshot (used ONLY when running `npm run dev` outside Atlassian Cloud)
let localPreviewState: DashboardSnapshot | null = null;

function createLocalPreviewSnapshot(): DashboardSnapshot {
  const cncProposal: SopProposal = {
    proposalId: 'prop-cnc-5x-400-v5',
    clusterId: 'cluster-cnc-5x-400',
    clusterTitle: 'CNC-5X-400 Recurring Field Incident Cluster (6 tickets)',
    equipmentId: 'CNC-5X-400',
    severity: 'CRITICAL',
    sopPageId: 'sop-page-101',
    sopTitle: 'SOP-101: CNC-5X-400 Spindle Overheating Troubleshooting',
    sopCurrentVersion: 4,
    status: 'PENDING_REVIEW',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    executiveSummary:
      '6 recurring E-402 spindle overheating incidents traced to clogged 5-micron inline coolant micro-filter (MF-400) and an outdated 72 C cooldown threshold. Lowering the threshold to 62 C and requiring MF-400 inspection plus >= 18 L/min flow verification before free-spin eliminates repeat shutdowns.',
    llmEngine: 'forge-llm:claude-haiku-5-5 (Runs on Atlassian)',
    driftItems: [
      {
        id: 'drift-1',
        driftType: 'OUTDATED_THRESHOLD',
        sectionHeading: '2. Thermal Thresholds & Inspection',
        currentText: 'Trigger manual cooldown if bearing temperature exceeds 72 C.',
        proposedText:
          'Trigger manual cooldown at 62 C (updated from 72 C for Ti-6Al-4V alloy batches) [OPS-101][OPS-104][OPS-108].',
        rationale:
          'Waiting until 72 C allowed bearing temperatures to spike to 78 C and risk $48k spindle seizure.',
        sourceIncidentKeys: ['OPS-101', 'OPS-104', 'OPS-108', 'OPS-119'],
      },
      {
        id: 'drift-2',
        driftType: 'MISSING_STEP',
        sectionHeading: '3. Corrective Procedure',
        currentText: 'No inspection of inline 5-micron micro-filter MF-400 or inline flowmeter.',
        proposedText:
          'Inspect/replace MF-400 5-micron filter (> 1.8 bar dP), bleed spindle jacket, and verify >= 18 L/min flow [OPS-101][OPS-104][OPS-108].',
        rationale:
          'Chiller and main tank read normal while blocked MF-400 filters starved spindle bearing jackets.',
        sourceIncidentKeys: ['OPS-101', 'OPS-104', 'OPS-108', 'OPS-112', 'OPS-116'],
      },
      {
        id: 'drift-3',
        driftType: 'SAFETY_WARNING',
        sectionHeading: '4. Safety & Escalation',
        currentText: 'No interlock warning before 1,500 RPM free-spin.',
        proposedText:
          'CRITICAL SAFETY WARNING: Do NOT run 1,500 RPM free-spin while MF-400 is blocked or flow < 18 L/min [OPS-101][OPS-108].',
        rationale: 'Free-spinning without coolant flow accelerated thermal seizure risk.',
        sourceIncidentKeys: ['OPS-101', 'OPS-108'],
      },
    ],
    sectionDiffs: [
      {
        sectionHeading: '2. Thermal Thresholds & Inspection',
        hasChanges: true,
        originalText:
          'Verify spindle bearing temperature via HMI Diagnostics screen. Normal operating limit is 68 C; trigger manual cooldown if bearing temperature exceeds 72 C.\nInspect primary coolant reservoir level and verify chiller outlet temperature is below 24 C.',
        proposedText:
          'Verify spindle bearing temperature via HMI Diagnostics screen. Trigger manual cooldown immediately if bearing temperature reaches 62 C (updated from 72 C for Ti-6Al-4V batches) [OPS-101][OPS-104][OPS-108].\nInspect primary coolant reservoir level and verify chiller outlet temperature is below 24 C.\nVerify inline spindle coolant flowmeter reads >= 18 L/min and check MF-400 5-micron micro-filter differential pressure (replace if > 1.8 bar) [OPS-101][OPS-104][OPS-108].',
        addedCount: 2,
        removedCount: 1,
        lines: [
          {
            type: 'removed',
            oldLineNumber: 1,
            content:
              'Verify spindle bearing temperature via HMI Diagnostics screen. Normal operating limit is 68 C; trigger manual cooldown if bearing temperature exceeds 72 C.',
            citedKeys: [],
          },
          {
            type: 'added',
            newLineNumber: 1,
            content:
              'Verify spindle bearing temperature via HMI Diagnostics screen. Trigger manual cooldown immediately if bearing temperature reaches 62 C (updated from 72 C for Ti-6Al-4V batches) [OPS-101][OPS-104][OPS-108].',
            citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          },
          {
            type: 'context',
            oldLineNumber: 2,
            newLineNumber: 2,
            content:
              'Inspect primary coolant reservoir level and verify chiller outlet temperature is below 24 C.',
            citedKeys: [],
          },
          {
            type: 'added',
            newLineNumber: 3,
            content:
              'Verify inline spindle coolant flowmeter reads >= 18 L/min and check MF-400 5-micron micro-filter differential pressure (replace if > 1.8 bar) [OPS-101][OPS-104][OPS-108].',
            citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          },
        ],
      },
      {
        sectionHeading: '3. Corrective Procedure',
        hasChanges: true,
        originalText: '',
        proposedText: '',
        addedCount: 2,
        removedCount: 1,
        lines: [
          {
            type: 'context',
            oldLineNumber: 1,
            newLineNumber: 1,
            content: 'Step 1: Pause active CNC program and retract spindle to safe Z-home position.',
            citedKeys: [],
          },
          {
            type: 'removed',
            oldLineNumber: 2,
            content: 'Step 2: Run spindle at 1,500 RPM free-spin for 10 minutes while coolant circulates.',
            citedKeys: [],
          },
          {
            type: 'added',
            newLineNumber: 2,
            content:
              'Step 2: Inspect and replace clogged 5-micron inline coolant micro-filter (MF-400) if differential pressure exceeds 1.8 bar, purge air lock via spindle jacket bleed valve, and verify coolant flow >= 18 L/min [OPS-101][OPS-104][OPS-108].',
            citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          },
          {
            type: 'added',
            newLineNumber: 3,
            content:
              'Step 3: Only after coolant flow >= 18 L/min is confirmed, run verification spin (800 RPM for 5 minutes or 1,500 RPM cooldown) while monitoring bearing temp [OPS-101][OPS-108][OPS-116].',
            citedKeys: ['OPS-101', 'OPS-108', 'OPS-116'],
          },
        ],
      },
    ],
    sourceIncidents: [
      {
        id: '10101',
        key: 'OPS-101',
        summary: 'CNC-5X-400 Alarm E-402 spindle overheating recurred 20 mins after SOP-101 reset',
        description: 'Spindle bearing temp spiked to 66 C during titanium milling on Unit #3.',
        resolutionNotes:
          'Found inline 5-micron spindle coolant micro-filter (MF-400) 85% clogged with fine titanium swarf. Replaced MF-400 cartridge, verified coolant flow rate >= 18 L/min. For Ti-6Al-4V alloy batch, bearing cooldown must trigger at 62 C (not 72 C).',
        comments: [
          {
            author: 'Marcus Chen (Senior Field Tech)',
            body: 'SOP-101 still says 72 C threshold and never mentions checking MF-400 or >= 18 L/min flow rate.',
            createdAt: '2026-11-12T10:25:00Z',
          },
        ],
        equipmentId: 'CNC-5X-400',
        component: 'Spindle Cooling',
        labels: ['cnc-5x-400', 'alarm-e402'],
        severity: 'CRITICAL',
        status: 'Closed',
        closedAt: '2026-11-12T11:40:00Z',
        assignee: 'Marcus Chen',
      },
      {
        id: '10102',
        key: 'OPS-104',
        summary: 'CNC-5X-400 Unit #1 thermal shutdown E-402 — clogged MF-400 micro-filter',
        description: 'Bearing temperature climbed from 58 C to 65 C rapidly during finishing pass.',
        resolutionNotes:
          'Replaced clogged MF-400 micro-filter and purged air lock from spindle jacket bleed valve. Flowmeter recovered from 7 L/min to 21 L/min (spec minimum 18 L/min). Triggering cooldown at 62 C prevented bearing damage.',
        comments: [],
        equipmentId: 'CNC-5X-400',
        component: 'Spindle Cooling',
        labels: ['cnc-5x-400', 'alarm-e402'],
        severity: 'CRITICAL',
        status: 'Closed',
        closedAt: '2026-11-15T15:00:00Z',
        assignee: 'Elena Rostova',
      },
      {
        id: '10103',
        key: 'OPS-108',
        summary: 'CNC-5X-400 Unit #4 repeated E-402 after night shift ran SOP-101 free-spin',
        description: 'Night operator waited until 72 C and ran 1,500 RPM free-spin; temp hit 78 C.',
        resolutionNotes:
          'MF-400 differential pressure exceeded 1.8 bar. Replaced cartridge, bled jacket, verified 19.5 L/min flow. Do NOT run 1,500 RPM free-spin until coolant flow >= 18 L/min is confirmed.',
        comments: [],
        equipmentId: 'CNC-5X-400',
        component: 'Spindle Cooling',
        labels: ['cnc-5x-400', 'alarm-e402'],
        severity: 'CRITICAL',
        status: 'Closed',
        closedAt: '2026-11-18T09:15:00Z',
        assignee: 'Marcus Chen',
      },
      {
        id: '10105',
        key: 'OPS-116',
        summary: 'CNC-5X-400 Unit #3 E-402 alarm — chiller outlet 21 C, jacket flow low',
        description: 'Alarm triggered during night run; main tank full.',
        resolutionNotes:
          'Found MF-400 differential pressure at 2.1 bar (> 1.8 bar limit). Swapped MF-400 filter, confirmed >= 18 L/min flow, and ran 5-minute low-speed verification at 800 RPM.',
        comments: [],
        equipmentId: 'CNC-5X-400',
        component: 'Spindle Cooling',
        labels: ['cnc-5x-400', 'alarm-e402'],
        severity: 'HIGH',
        status: 'Closed',
        closedAt: '2026-11-25T06:45:00Z',
        assignee: 'Marcus Chen',
      },
    ],
    faithfulness: {
      proposalId: 'prop-cnc-5x-400-v5',
      evaluatedAt: new Date().toISOString(),
      modelUsed: 'hybrid:forge-llm:claude-sonnet-5-5+guardrail',
      judgeUnavailable: false,
      totalClaims: 4,
      supportedClaims: 4,
      partiallySupportedClaims: 0,
      unsupportedClaims: 0,
      contradictedClaims: 0,
      faithfulnessScore: 100,
      citationCoverage: 100,
      gateStatus: 'PASS',
      gateThreshold: 85,
      hallucinationFlags: [],
      claims: [
        {
          claimId: 'claim-1',
          text: 'Trigger manual cooldown immediately if bearing temperature reaches 62 C (updated from 72 C for Ti-6Al-4V batches) [OPS-101][OPS-104][OPS-108].',
          sectionHeading: '2. Thermal Thresholds & Inspection',
          citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          verdict: 'SUPPORTED',
          corroborationStatus: 'CORROBORATED',
          corroboratingTicketCount: 3,
          corroboratingEngineerCount: 2,
          matchedEvidence:
            '[OPS-101] For Ti-6Al-4V alloy batch, bearing cooldown must trigger at 62 C (not 72 C) to avoid thermal seizure.',
          reasoning: 'All technical parameters (62 C, 72 C, Ti-6Al-4V) verified on exact token boundaries across 3 independent tickets.',
        },
        {
          claimId: 'claim-2',
          text: 'Verify inline spindle coolant flowmeter reads >= 18 L/min and check MF-400 5-micron micro-filter differential pressure (replace if > 1.8 bar) [OPS-101][OPS-104][OPS-108].',
          sectionHeading: '2. Thermal Thresholds & Inspection',
          citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          verdict: 'SUPPORTED',
          corroborationStatus: 'CORROBORATED',
          corroboratingTicketCount: 4,
          corroboratingEngineerCount: 3,
          matchedEvidence:
            '[OPS-108] MF-400 coolant micro-filter differential pressure exceeded 1.8 bar. Verified coolant flow >= 18 L/min.',
          reasoning: 'All technical parameters (18 L/min, 5-micron, 1.8 bar, MF-400) independently corroborated across 3 engineers.',
        },
        {
          claimId: 'claim-3',
          text: 'Inspect and replace clogged 5-micron inline coolant micro-filter (MF-400), purge air lock via spindle jacket bleed valve, and verify coolant flow >= 18 L/min [OPS-101][OPS-104][OPS-108].',
          sectionHeading: '3. Corrective Procedure',
          citedKeys: ['OPS-101', 'OPS-104', 'OPS-108'],
          verdict: 'SUPPORTED',
          corroborationStatus: 'CORROBORATED',
          corroboratingTicketCount: 4,
          corroboratingEngineerCount: 3,
          matchedEvidence:
            '[OPS-104] Replaced clogged MF-400 micro-filter and purged air lock from spindle jacket bleed valve.',
          reasoning: 'Procedure and parameters strictly grounded in trusted technician resolutions.',
        },
        {
          claimId: 'claim-4',
          text: 'Only after coolant flow >= 18 L/min is confirmed, run verification spin (800 RPM for 5 minutes or 1,500 RPM cooldown) [OPS-101][OPS-108][OPS-116].',
          sectionHeading: '3. Corrective Procedure',
          citedKeys: ['OPS-101', 'OPS-108', 'OPS-116'],
          verdict: 'SUPPORTED',
          corroborationStatus: 'CORROBORATED',
          corroboratingTicketCount: 2,
          corroboratingEngineerCount: 2,
          matchedEvidence:
            '[OPS-116] Confirmed >= 18 L/min flow rate, and completed 5-minute low-speed verification at 800 RPM.',
          reasoning: 'All measurements (18 L/min, 800 RPM, 5 min, 1,500 RPM) corroborated across 2 engineers.',
        },
      ],
    },
  };

  return {
    config: {
      jsmProjectKey: 'ENGS',
      confluenceSpaceKey: 'SOP',
      lookbackDays: 30,
      minClusterSize: 2,
      faithfulnessThreshold: 85,
      demoModeFallback: false,
    },
    sops: [
      {
        pageId: 'sop-page-101',
        spaceKey: 'SOP',
        title: 'SOP-101: CNC-5X-400 Spindle Overheating Troubleshooting',
        version: 4,
        equipmentTags: ['CNC-5X-400'],
        updatedAt: '2025-08-14T09:00:00Z',
      },
      {
        pageId: 'sop-page-202',
        spaceKey: 'SOP',
        title: 'SOP-202: PUMP-CL-220 High-Pressure Coolant Pump Seal Maintenance',
        version: 3,
        equipmentTags: ['PUMP-CL-220'],
        updatedAt: '2025-06-03T11:30:00Z',
      },
      {
        pageId: 'sop-page-303',
        spaceKey: 'SOP',
        title: 'SOP-303: PLC-S7-1500 Line 3 Safety Interlock Fault Recovery',
        version: 2,
        equipmentTags: ['PLC-S7-1500'],
        updatedAt: '2025-04-21T14:15:00Z',
      },
      {
        pageId: 'sop-page-404',
        spaceKey: 'SOP',
        title: 'SOP-404: AGV-900 Battery Swap & Charging Bay Inspection',
        version: 5,
        equipmentTags: ['AGV-900'],
        updatedAt: '2026-10-12T08:00:00Z',
      },
    ],
    effectivenessBySopPageId: {
      'sop-page-101': {
        sopPageId: 'sop-page-101',
        sopTitle: 'SOP-101: CNC-5X-400 Spindle Overheating Troubleshooting',
        equipmentId: 'CNC-5X-400',
        status: 'NO_PUBLISHED_CAPA',
        publishedVersion: 4,
        windowDays: 30,
        prePublishIncidents: 6,
        postPublishIncidents: 0,
        recurrenceDeltaPct: null,
      },
      'sop-page-202': {
        sopPageId: 'sop-page-202',
        sopTitle: 'SOP-202: PUMP-CL-220 High-Pressure Coolant Pump Seal Maintenance',
        equipmentId: 'PUMP-CL-220',
        status: 'NO_PUBLISHED_CAPA',
        publishedVersion: 3,
        windowDays: 30,
        prePublishIncidents: 5,
        postPublishIncidents: 0,
        recurrenceDeltaPct: null,
      },
      'sop-page-303': {
        sopPageId: 'sop-page-303',
        sopTitle: 'SOP-303: PLC-S7-1500 Line 3 Safety Interlock Fault Recovery',
        equipmentId: 'PLC-S7-1500',
        status: 'MONITORING',
        publishedVersion: 3,
        publishedAt: '2026-12-03T18:00:00Z',
        capaId: 'CAPA-2026-PLC303',
        windowDays: 30,
        prePublishIncidents: 5,
        postPublishIncidents: 0,
        recurrenceDeltaPct: -100,
      },
      'sop-page-404': {
        sopPageId: 'sop-page-404',
        sopTitle: 'SOP-404: AGV-900 Battery Swap & Charging Bay Inspection',
        equipmentId: 'AGV-900',
        status: 'VERIFIED_REDUCTION',
        publishedVersion: 5,
        publishedAt: '2026-10-12T08:00:00Z',
        capaId: 'CAPA-2026-AGV900',
        windowDays: 30,
        prePublishIncidents: 6,
        postPublishIncidents: 2,
        recurrenceDeltaPct: -67,
      },
    },
    proposals: [cncProposal],
    auditLog: [
      {
        auditId: 'audit-preview-1',
        timestamp: new Date().toISOString(),
        action: 'SCAN_COMPLETED',
        actor: 'Scheduled Drift Scanner',
        details: 'Scanned 18 closed JSM incidents, detected 3 recurring SOP drift clusters (100% Faithfulness).',
      },
    ],
    metrics: {
      activeDriftAlerts: 3,
      publishedHeals: 1,
      meanFaithfulnessScore: 100,
      incidentsAnalyzed: 18,
      estimatedHoursSaved: 22.4,
      verifiedRecurrenceReductionPct: 67,
      verifiedCapaCount: 1,
    },
    dataSource: 'LIVE_ATLASSIAN',
  };
}

export async function apiGetDashboard(isForge: boolean): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('getDashboard')) as DashboardSnapshot;
  }
  if (!localPreviewState) {
    localPreviewState = createLocalPreviewSnapshot();
  }
  return structuredClone(localPreviewState);
}

export async function apiRunScan(isForge: boolean): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('runScan', {})) as DashboardSnapshot;
  }
  localPreviewState = createLocalPreviewSnapshot();
  return structuredClone(localPreviewState);
}

export async function apiStartAsyncScan(isForge: boolean): Promise<{
  queued: boolean;
  job: ActiveScanJob;
  dashboard?: DashboardSnapshot;
}> {
  if (isForge) {
    return (await invokeForge('startAsyncScan', {})) as {
      queued: boolean;
      job: ActiveScanJob;
      dashboard?: DashboardSnapshot;
    };
  }
  const dash = await apiRunScan(false);
  return {
    queued: false,
    job: {
      jobId: `job-${Date.now()}`,
      stage: 'COMPLETED',
      progressPercent: 100,
      message: 'Completed preview drift scan.',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    dashboard: dash,
  };
}

export async function apiGetScanJobStatus(isForge: boolean): Promise<{
  job: ActiveScanJob | null;
  dashboard?: DashboardSnapshot;
}> {
  if (isForge) {
    return (await invokeForge('getScanJobStatus')) as {
      job: ActiveScanJob | null;
      dashboard?: DashboardSnapshot;
    };
  }
  return { job: null };
}

export async function apiReEvaluate(
  isForge: boolean,
  proposalId: string
): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('reEvaluateProposal', { proposalId })) as DashboardSnapshot;
  }
  return apiGetDashboard(false);
}

export async function apiSaveEditedSection(
  isForge: boolean,
  proposalId: string,
  sectionHeading: string,
  proposedText: string
): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('saveEditedSection', {
      proposalId,
      sectionHeading,
      proposedText,
    })) as DashboardSnapshot;
  }
  if (!localPreviewState) localPreviewState = createLocalPreviewSnapshot();
  localPreviewState.proposals = localPreviewState.proposals.map((p) => {
    if (p.proposalId !== proposalId) return p;
    return {
      ...p,
      sectionDiffs: p.sectionDiffs.map((s) =>
        s.sectionHeading === sectionHeading ? { ...s, proposedText } : s
      ),
    };
  });
  return structuredClone(localPreviewState);
}

export interface PublishCapaPayload {
  proposalId: string;
  approvedBy: string;
  approverRole: string;
  capaId: string;
  complianceFramework: ComplianceFramework;
  verificationAttestation: boolean;
}

export async function apiPublishProposal(
  isForge: boolean,
  payload: PublishCapaPayload
): Promise<{ dashboard: DashboardSnapshot; publishedToCloud: boolean }> {
  if (isForge) {
    const res = (await invokeForge('publishProposal', payload)) as {
      result: { publishedToCloud: boolean };
      dashboard: DashboardSnapshot;
    };
    return { dashboard: res.dashboard, publishedToCloud: res.result.publishedToCloud };
  }
  if (!localPreviewState) localPreviewState = createLocalPreviewSnapshot();
  const signedAt = new Date().toISOString();
  localPreviewState.proposals = localPreviewState.proposals.map((p) =>
    p.proposalId === payload.proposalId
      ? {
          ...p,
          status: 'PUBLISHED',
          sopNewVersion: p.sopCurrentVersion + 1,
          publishedAt: signedAt,
          publishedBy: payload.approvedBy,
          capaSignOff: {
            capaId: payload.capaId,
            framework: payload.complianceFramework,
            approverName: payload.approvedBy,
            approverRole: payload.approverRole,
            verificationAttestation: payload.verificationAttestation,
            signedAt,
          },
        }
      : p
  );
  localPreviewState.metrics.activeDriftAlerts = localPreviewState.proposals.filter(
    (p) => p.status === 'PENDING_REVIEW'
  ).length;
  localPreviewState.metrics.publishedHeals = localPreviewState.proposals.filter(
    (p) => p.status === 'PUBLISHED'
  ).length;
  localPreviewState.auditLog.unshift({
    auditId: `audit-${Date.now()}`,
    timestamp: signedAt,
    action: 'SOP_PUBLISHED',
    actor: `${payload.approvedBy} (${payload.approverRole})`,
    proposalId: payload.proposalId,
    details: `[${payload.capaId} • ${payload.complianceFramework}] Published controlled SOP revision to Confluence.`,
  });
  return { dashboard: structuredClone(localPreviewState), publishedToCloud: false };
}

export async function apiRejectProposal(
  isForge: boolean,
  proposalId: string,
  reason: string
): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('rejectProposal', { proposalId, reason })) as DashboardSnapshot;
  }
  if (!localPreviewState) localPreviewState = createLocalPreviewSnapshot();
  localPreviewState.proposals = localPreviewState.proposals.map((p) =>
    p.proposalId === proposalId ? { ...p, status: 'REJECTED', rejectionReason: reason } : p
  );
  localPreviewState.metrics.activeDriftAlerts = localPreviewState.proposals.filter(
    (p) => p.status === 'PENDING_REVIEW'
  ).length;
  return structuredClone(localPreviewState);
}

export async function apiGetIssueDrift(
  isForge: boolean,
  issueKey: string
): Promise<IssueDriftContext> {
  if (isForge) {
    return (await invokeForge('getIssueDrift', { issueKey })) as IssueDriftContext;
  }
  const snap = await apiGetDashboard(false);
  const prop = snap.proposals[0];
  return {
    incident: prop.sourceIncidents[0],
    matchedSop: { pageId: prop.sopPageId, title: prop.sopTitle, version: prop.sopCurrentVersion },
    matchConfidence: 0.94,
    existingProposal: prop,
    relatedIncidentCount: prop.sourceIncidents.length,
  };
}

export async function apiDraftPatchForIssue(
  isForge: boolean,
  issueKey: string,
  sopPageId?: string
): Promise<IssueDriftContext> {
  if (isForge) {
    const res = (await invokeForge('draftPatchForIssue', { issueKey, sopPageId })) as {
      issueContext: IssueDriftContext;
    };
    return res.issueContext;
  }
  return apiGetIssueDrift(false, issueKey);
}

export async function apiUpdateConfig(
  isForge: boolean,
  config: Partial<AppConfig>
): Promise<DashboardSnapshot> {
  if (isForge) {
    return (await invokeForge('updateConfig', config)) as DashboardSnapshot;
  }
  if (!localPreviewState) localPreviewState = createLocalPreviewSnapshot();
  localPreviewState.config = {
    ...(localPreviewState.config ?? {
      jsmProjectKey: 'SOP',
      confluenceSpaceKey: 'SOP',
      lookbackDays: 30,
      minClusterSize: 2,
      faithfulnessThreshold: 85,
      demoModeFallback: true,
    }),
    ...config,
  };
  return structuredClone(localPreviewState);
}

export async function apiSimulateHallucinationTrap(
  isForge: boolean,
  proposalId: string
): Promise<{ simulatedReport: FaithfulnessReport; injectedClaims: string[] }> {
  if (isForge) {
    return (await invokeForge('simulateHallucinationTrap', { proposalId })) as {
      simulatedReport: FaithfulnessReport;
      injectedClaims: string[];
    };
  }
  const injectedClaims = [
    'Set emergency shutoff threshold to 51 C and over-torque housing bolts to 42 Nm using Part #OR-999-PTFE [OPS-101].',
    'Replace servo encoder gear assembly every 500 hours per external directive [SOP-999].',
  ];
  return {
    injectedClaims,
    simulatedReport: {
      proposalId: `${proposalId}-trap-sim`,
      evaluatedAt: new Date().toISOString(),
      modelUsed: 'hybrid:forge-llm:claude-sonnet-5-5+guardrail',
      totalClaims: 2,
      supportedClaims: 0,
      partiallySupportedClaims: 0,
      unsupportedClaims: 0,
      contradictedClaims: 2,
      faithfulnessScore: 0,
      citationCoverage: 50,
      gateStatus: 'BLOCK',
      gateThreshold: 85,
      hallucinationFlags: [
        '[CONTRADICTED] Hallucination Stress-Test: Ungrounded technical parameter/part code(s) not present in source JSM tickets: 51 c, 42 nm, OR-999-PTFE.',
        '[CONTRADICTED] Hallucination Stress-Test: Fabricated or out-of-scope citation(s): SOP-999 not found in source JSM incident cluster.',
      ],
      claims: [
        {
          claimId: 'claim-1',
          text: injectedClaims[0],
          sectionHeading: 'Hallucination Stress-Test (Simulated LLM Drift)',
          citedKeys: ['OPS-101'],
          verdict: 'CONTRADICTED',
          matchedEvidence: '[OPS-101] Trigger cooldown at 62 C; verified flow >= 18 L/min.',
          reasoning:
            'Ungrounded technical parameter/part code(s) not present in source JSM tickets: 51 c, 42 nm, OR-999-PTFE. Potential LLM hallucination.',
        },
        {
          claimId: 'claim-2',
          text: injectedClaims[1],
          sectionHeading: 'Hallucination Stress-Test (Simulated LLM Drift)',
          citedKeys: ['SOP-999'],
          verdict: 'CONTRADICTED',
          matchedEvidence: 'None — fabricated ticket reference detected',
          reasoning:
            'Fabricated or out-of-scope citation(s): SOP-999 not found in source JSM incident cluster.',
        },
      ],
    },
  };
}

export async function openRovoAgentChat(prompt: string): Promise<boolean> {
  try {
    const bridge = (await import('@forge/bridge')) as unknown as {
      rovo?: {
        open?: (opts: { type: 'forge'; agentKey: string; agentName: string; prompt: string }) => Promise<void>;
      };
    };
    if (typeof bridge.rovo?.open === 'function') {
      await bridge.rovo.open({
        type: 'forge',
        agentKey: 'soppulse-healer-agent',
        agentName: 'SOPPulse Healer Agent',
        prompt,
      });
      return true;
    }
  } catch {
    // Rovo Chat not enabled on current site or running in local preview
  }
  return false;
}
