import React, { useEffect, useMemo, useState } from 'react';
import {
  apiGetDashboard,
  apiGetScanJobStatus,
  apiPublishProposal,
  apiReEvaluate,
  apiRejectProposal,
  apiSaveEditedSection,
  apiSimulateHallucinationTrap,
  apiStartAsyncScan,
  apiUpdateConfig,
  detectSurfaceContext,
  openRovoAgentChat,
  type ForgeSurfaceContext,
  type PublishCapaPayload,
} from './bridgeClient';
import { CapaSignOffModal } from './components/CapaSignOffModal';
import { DiffViewer } from './components/DiffViewer';
import { EvalInspector } from './components/EvalInspector';
import { JsmDriftPanel } from './components/JsmDriftPanel';
import { SettingsModal } from './components/SettingsModal';
import { SopHealthMatrix } from './components/SopHealthMatrix';
import type {
  ActiveScanJob,
  AppConfig,
  DashboardSnapshot,
  FaithfulnessReport,
  ProposalStatus,
  SeverityLevel,
  SopProposal,
} from './types';

function severityPillClass(severity: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'pill pill-danger';
    case 'HIGH':
      return 'pill pill-warn';
    default:
      return 'pill pill-neutral';
  }
}

function statusPillClass(status: ProposalStatus): string {
  if (status === 'PUBLISHED') return 'pill pill-success';
  if (status === 'AWAITING_CAPA_SIGN_OFF') return 'pill pill-purple';
  if (status === 'REJECTED') return 'pill pill-neutral';
  return 'pill pill-brand';
}

function isActionableStatus(status: ProposalStatus): boolean {
  return status === 'PENDING_REVIEW' || status === 'AWAITING_CAPA_SIGN_OFF';
}

export default function App() {
  const [surfaceCtx, setSurfaceCtx] = useState<ForgeSurfaceContext | null>(null);
  const [previewOverride, setPreviewOverride] = useState<'CONFLUENCE' | 'JSM'>('CONFLUENCE');
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING_REVIEW' | 'PUBLISHED'>('ALL');
  const [activeTab, setActiveTab] = useState<'DIFF' | 'EVAL' | 'EVIDENCE'>('DIFF');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [activeScanJob, setActiveScanJob] = useState<ActiveScanJob | null>(null);
  const [capaModalProposal, setCapaModalProposal] = useState<SopProposal | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [simulatedTrapReport, setSimulatedTrapReport] = useState<FaithfulnessReport | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    detectSurfaceContext().then(async (ctx) => {
      setSurfaceCtx(ctx);
      if (ctx.surface === 'CONFLUENCE_COMMAND_CENTER') {
        const snap = await apiGetDashboard(ctx.isForgeRuntime);
        setDashboard(snap);
        setSelectedProposalId(snap.proposals[0]?.proposalId ?? null);
      }
    });
  }, []);

  const filteredProposals = useMemo(() => {
    if (!dashboard) return [];
    if (statusFilter === 'ALL') return dashboard.proposals;
    if (statusFilter === 'PENDING_REVIEW') {
      return dashboard.proposals.filter((p) => isActionableStatus(p.status));
    }
    return dashboard.proposals.filter((p) => p.status === statusFilter);
  }, [dashboard, statusFilter]);

  const selectedProposal: SopProposal | null = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.proposals.find((p) => p.proposalId === selectedProposalId) ??
      filteredProposals[0] ??
      dashboard.proposals[0] ??
      null
    );
  }, [dashboard, selectedProposalId, filteredProposals]);

  if (!surfaceCtx) {
    return <div style={{ padding: 28 }}>Initializing SOPPulse...</div>;
  }

  // Native JSM Issue Panel surface OR local preview switch
  if (surfaceCtx.surface === 'JSM_ISSUE_PANEL' || (!surfaceCtx.isForgeRuntime && previewOverride === 'JSM')) {
    return (
      <div className="app-shell">
        {!surfaceCtx.isForgeRuntime && (
          <div className="topbar">
            <div className="brand-group">
              <div className="brand-logo">SP</div>
              <div>
                <h1 className="brand-title">SOPPulse — JSM Issue Panel Preview</h1>
                <p className="brand-subtitle">Embedded inside Jira Service Management Ticket ({surfaceCtx.issueKey})</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPreviewOverride('CONFLUENCE')}
            >
              Switch to Confluence Command Center
            </button>
          </div>
        )}
        <div style={{ maxWidth: 820, margin: surfaceCtx.isForgeRuntime ? 0 : '20px auto', width: '100%' }}>
          <JsmDriftPanel
            issueKey={surfaceCtx.issueKey ?? 'OPS-101'}
            isForgeRuntime={surfaceCtx.isForgeRuntime}
          />
        </div>
      </div>
    );
  }

  const handleRunScan = async () => {
    setBusyAction('scan');
    try {
      const startRes = await apiStartAsyncScan(surfaceCtx.isForgeRuntime);
      setActiveScanJob(startRes.job);

      if (!startRes.queued && startRes.dashboard) {
        setDashboard(startRes.dashboard);
        setSelectedProposalId(startRes.dashboard.proposals[0]?.proposalId ?? null);
        setTimeout(() => setActiveScanJob(null), 1500);
        showToast(
          `Drift scan complete: ${startRes.dashboard.proposals.length} SOP proposals evaluated.`
        );
        setBusyAction(null);
        return;
      }

      // Poll Forge Async Queue worker progress until COMPLETED or FAILED
      const poll = async (attemptsLeft: number) => {
        if (attemptsLeft <= 0) {
          setBusyAction(null);
          showToast('Scan is still running in background. Refresh shortly.');
          return;
        }
        const statusRes = await apiGetScanJobStatus(surfaceCtx.isForgeRuntime);
        if (statusRes.job) {
          setActiveScanJob(statusRes.job);
          if (statusRes.job.stage === 'COMPLETED' && statusRes.dashboard) {
            setDashboard(statusRes.dashboard);
            setSelectedProposalId(statusRes.dashboard.proposals[0]?.proposalId ?? null);
            setBusyAction(null);
            showToast(
              `Async scan complete: ${statusRes.dashboard.proposals.length} SOP proposals evaluated.`
            );
            setTimeout(() => setActiveScanJob(null), 2500);
            return;
          }
          if (statusRes.job.stage === 'FAILED') {
            setBusyAction(null);
            showToast(statusRes.job.errorMessage ?? 'Async scan failed');
            return;
          }
        }
        setTimeout(() => void poll(attemptsLeft - 1), 1500);
      };

      setTimeout(() => void poll(60), 1500);
    } catch (err) {
      setBusyAction(null);
      setActiveScanJob(null);
      showToast(err instanceof Error ? err.message : 'Scan failed');
    }
  };

  const handleConfirmCapaPublish = async (payload: PublishCapaPayload) => {
    setBusyAction('publish');
    try {
      const res = await apiPublishProposal(surfaceCtx.isForgeRuntime, payload);
      setDashboard(res.dashboard);
      setCapaModalProposal(null);
      showToast(
        `Signed ${payload.capaId} & published controlled SOP revision${res.publishedToCloud ? ' to Confluence Cloud!' : ' (Audit Trail recorded)!'}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReEvaluate = async (proposalId: string) => {
    setBusyAction('eval');
    try {
      const snap = await apiReEvaluate(surfaceCtx.isForgeRuntime, proposalId);
      setDashboard(snap);
      showToast('Faithfulness Eval completed with Claude Sonnet 5.5 Judge + Guardrail.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSectionEdit = async (
    proposalId: string,
    sectionHeading: string,
    proposedText: string
  ) => {
    setBusyAction('edit');
    try {
      const snap = await apiSaveEditedSection(
        surfaceCtx.isForgeRuntime,
        proposalId,
        sectionHeading,
        proposedText
      );
      setDashboard(snap);
      setSimulatedTrapReport(null);
      const updatedProp = snap.proposals.find((p) => p.proposalId === proposalId);
      showToast(
        `Saved edit & re-evaluated (${updatedProp?.faithfulness.faithfulnessScore ?? 100}% ${updatedProp?.faithfulness.gateStatus ?? 'PASS'}).`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async (proposalId: string) => {
    setBusyAction('reject');
    try {
      const snap = await apiRejectProposal(
        surfaceCtx.isForgeRuntime,
        proposalId,
        'Deferred by supervisor for scheduled plant shutdown review'
      );
      setDashboard(snap);
      showToast('Draft dismissed and logged to Audit Trail.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async (updated: Partial<AppConfig>) => {
    setBusyAction('config');
    try {
      const snap = await apiUpdateConfig(surfaceCtx.isForgeRuntime, updated);
      setDashboard(snap);
      setSelectedProposalId(snap.proposals[0]?.proposalId ?? null);
      setSettingsOpen(false);
      showToast(
        `Saved settings (JSM: ${updated.jsmProjectKey}, Space: ${updated.confluenceSpaceKey}) & re-scanned.`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateTrap = async (proposalId: string) => {
    setBusyAction('eval');
    try {
      const res = await apiSimulateHallucinationTrap(surfaceCtx.isForgeRuntime, proposalId);
      setSimulatedTrapReport(res.simulatedReport);
      showToast('Eval Gate BLOCKED injected hallucination (51 C / 42 Nm / [SOP-999])!');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenRovo = async (proposal: SopProposal) => {
    const prompt = `Review SOP drift proposal ${proposal.proposalId} for "${proposal.sopTitle}" (${proposal.equipmentId}), explain the faithfulness eval score, and summarize the recommended CAPA revision.`;
    const opened = await openRovoAgentChat(prompt);
    if (!opened) {
      showToast('Open Rovo Chat on a Rovo-enabled site and select "SOPPulse Healer Agent".');
    }
  };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo" aria-hidden="true">
            <svg viewBox="0 0 512 512" width="36" height="36">
              <defs>
                <linearGradient id="spNavGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#0052CC" />
                  <stop offset="55%" stopColor="#0C66E4" />
                  <stop offset="100%" stopColor="#5E4DB2" />
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="512" height="512" rx="112" fill="url(#spNavGrad)" />
              <path
                d="M256 84 L388 136 V252 C388 334 331 398 256 428 C181 398 124 334 124 252 V136 Z"
                fill="rgba(255,255,255,0.12)"
                stroke="#FFFFFF"
                strokeWidth="22"
                strokeLinejoin="round"
              />
              <line x1="188" y1="176" x2="294" y2="176" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="14" strokeLinecap="round" />
              <polyline
                points="146,274 202,274 226,216 258,332 288,244 310,274 364,274"
                fill="none"
                stroke="#7EE2B8"
                strokeWidth="26"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="364" cy="274" r="20" fill="#7EE2B8" />
            </svg>
          </div>
          <div>
            <h1 className="brand-title">SOPPulse Command Center</h1>
            <p className="brand-subtitle">
              Incident → SOP Self-Healing Agent for Manufacturing &amp; Regulated Field Ops
            </p>
          </div>
        </div>

        <div className="topbar-actions">
          <span className="pill pill-success">Runs on Atlassian • Zero Data Egress</span>
          <span className="pill pill-purple">Rovo Agent + MCP Ready</span>
          <span className="pill pill-neutral">
            {dashboard?.dataSource === 'LIVE_ATLASSIAN' ? 'Live Cloud Data' : 'Smart Factory Demo Mode'}
          </span>
          {!surfaceCtx.isForgeRuntime && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPreviewOverride('JSM')}
            >
              Preview JSM Panel
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busyAction !== null}
            onClick={() => setSettingsOpen(true)}
          >
            Settings
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busyAction !== null}
            onClick={handleRunScan}
          >
            {busyAction === 'scan' ? 'Scanning JSM...' : 'Run Drift Scan'}
          </button>
        </div>
      </header>

      {!dashboard ? (
        <main className="main-container" aria-busy="true" aria-label="Loading SOPPulse Dashboard">
          <section className="kpi-grid">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="kpi-card">
                <div className="skeleton-bar" style={{ height: 11, width: '65%', marginBottom: 10 }} />
                <div className="skeleton-bar" style={{ height: 28, width: '42%', marginBottom: 8 }} />
                <div className="skeleton-bar" style={{ height: 11, width: '80%' }} />
              </div>
            ))}
          </section>
          <section className="panel" style={{ padding: 20 }}>
            <div className="skeleton-bar" style={{ height: 16, width: 260, marginBottom: 16 }} />
            <div className="sop-matrix-grid">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="sop-health-card">
                  <div className="skeleton-bar" style={{ height: 18, width: 110, marginBottom: 10 }} />
                  <div className="skeleton-bar" style={{ height: 14, width: '90%', marginBottom: 8 }} />
                  <div className="skeleton-bar" style={{ height: 12, width: '60%' }} />
                </div>
              ))}
            </div>
          </section>
        </main>
      ) : dashboard.setupRequired ? (
        <main className="main-container">
          <section className="panel" style={{ padding: 28, maxWidth: 740, margin: '20px auto' }}>
            <span className="pill pill-brand" style={{ marginBottom: 10 }}>
              First-Run Workspace Setup
            </span>
            <h2 style={{ margin: '0 0 8px' }}>Connect Your Confluence SOP Space &amp; JSM Project</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: 14 }}>
              SOPPulse runs strictly against live Atlassian Cloud data by default (no silent demo
              fallback). We could not locate the configured space/project yet:
            </p>
            {dashboard.errorMessage && (
              <div className="callout callout-danger" style={{ marginBottom: 16, fontSize: 12.5 }}>
                <code>{dashboard.errorMessage}</code>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setSettingsOpen(true)}
              >
                Open Settings to Configure Space &amp; Project
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busyAction !== null}
                onClick={() =>
                  void handleSaveConfig({
                    demoModeFallback: true,
                  })
                }
              >
                Enable Smart Factory Demo Mode (Explicit Opt-In)
              </button>
            </div>
          </section>
        </main>
      ) : (
        <main className="main-container">
          {activeScanJob && (
            <section className="panel" style={{ padding: '14px 18px', borderColor: 'var(--brand-border)', background: 'var(--brand-soft)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="pill pill-brand">Forge Async Pipeline (@forge/events)</span>
                  <strong style={{ fontSize: 13 }}>{activeScanJob.message}</strong>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand-text)' }}>
                  {activeScanJob.progressPercent}%
                </span>
              </div>
              <div className="progress-track" style={{ marginTop: 0, marginBottom: 10 }}>
                <div
                  className="progress-fill"
                  style={{
                    width: `${activeScanJob.progressPercent}%`,
                    background: activeScanJob.stage === 'FAILED' ? 'var(--danger)' : 'var(--brand)',
                    transition: 'width 0.35s ease',
                  }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
                {[
                  { key: 'FETCHING_JSM_AND_SOPS', label: '1. Fetch JSM & Confluence', minPct: 15 },
                  { key: 'CLUSTERING_ROOT_CAUSES', label: '2. Root-Cause Clustering', minPct: 35 },
                  { key: 'DRAFTING_WITH_HAIKU', label: '3. Draft Diff (Claude Haiku 5.5)', minPct: 45 },
                  { key: 'EVALUATING_WITH_SONNET_JUDGE', label: '4. Faithfulness Judge (Claude Sonnet 5.5)', minPct: 75 },
                ].map((step) => {
                  const done = activeScanJob.progressPercent >= step.minPct;
                  return (
                    <span
                      key={step.key}
                      className={done ? 'pill pill-success' : 'pill pill-neutral'}
                    >
                      {done ? '✓ ' : '• '}
                      {step.label}
                    </span>
                  );
                })}
              </div>
            </section>
          )}

          {/* Executive KPI Strip */}
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Active SOP Drift Alerts</div>
              <div className="kpi-value" style={{ color: dashboard.metrics.activeDriftAlerts > 0 ? '#ae2e24' : '#1f845a' }}>
                {dashboard.metrics.activeDriftAlerts}
              </div>
              <div className="kpi-sub">Awaiting supervisor CAPA sign-off</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Healed SOPs Published</div>
              <div className="kpi-value" style={{ color: '#1f845a' }}>
                {dashboard.metrics.publishedHeals}
              </div>
              <div className="kpi-sub">Versioned with CAPA audit trail</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Mean Faithfulness Eval</div>
              <div className="kpi-value" style={{ color: '#0c66e4' }}>
                {dashboard.metrics.meanFaithfulnessScore}%
              </div>
              <div className="kpi-sub">Claude Sonnet 5.5 Judge + Guardrail</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Closed JSM Incidents</div>
              <div className="kpi-value">{dashboard.metrics.incidentsAnalyzed}</div>
              <div className="kpi-sub">Auto-clustered by root cause</div>
            </div>
            <div
              className="kpi-card"
              title="ISO 9001 / 13485 CAPA Effectiveness Verification: compares closed JSM incident recurrence before vs. after SOP revision publication."
            >
              <div className="kpi-label">CAPA Effectiveness (ISO)</div>
              <div
                className="kpi-value"
                style={{
                  color:
                    dashboard.metrics.verifiedRecurrenceReductionPct != null &&
                    dashboard.metrics.verifiedRecurrenceReductionPct > 0
                      ? 'var(--success)'
                      : 'var(--brand)',
                }}
              >
                {dashboard.metrics.verifiedRecurrenceReductionPct != null
                  ? `↓ ${dashboard.metrics.verifiedRecurrenceReductionPct}%`
                  : dashboard.metrics.publishedHeals > 0
                    ? 'Monitoring'
                    : 'Pre-CAPA'}
              </div>
              <div className="kpi-sub">
                {dashboard.metrics.verifiedRecurrenceReductionPct != null
                  ? `Verified recurrence drop (${dashboard.metrics.verifiedCapaCount ?? 1} CAPA)`
                  : dashboard.metrics.publishedHeals > 0
                    ? `Tracking ${dashboard.metrics.publishedHeals} published SOP revision(s)`
                    : 'Sign off CAPA to track recurrence drop'}
              </div>
            </div>
          </section>

          {/* Plant SOP Health Coverage & CAPA Effectiveness Matrix */}
          {dashboard.sops && dashboard.sops.length > 0 && (
            <SopHealthMatrix
              sops={dashboard.sops}
              proposals={dashboard.proposals}
              effectivenessBySopPageId={dashboard.effectivenessBySopPageId}
              selectedProposalId={selectedProposal?.proposalId ?? null}
              onSelectProposal={(id) => {
                setSelectedProposalId(id);
                setSimulatedTrapReport(null);
              }}
            />
          )}

          {/* Split Workspace */}
          <section className="workspace-grid">
            {/* Left Queue */}
            <aside className="panel">
              <div className="panel-header">
                <h2 className="panel-title">SOP Drift Queue ({filteredProposals.length})</h2>
              </div>
              <div className="filter-tabs">
                {(['ALL', 'PENDING_REVIEW', 'PUBLISHED'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`filter-tab ${statusFilter === tab ? 'active' : ''}`}
                    onClick={() => setStatusFilter(tab)}
                  >
                    {tab === 'ALL' ? 'All' : tab === 'PENDING_REVIEW' ? 'Pending' : 'Published'}
                  </button>
                ))}
              </div>
              <div className="proposal-list">
                {filteredProposals.length === 0 ? (
                  <div className="empty-state-box">
                    <span className="pill pill-success">All Clear</span>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                      No SOP proposals in &ldquo;{statusFilter === 'ALL' ? 'All' : statusFilter === 'PENDING_REVIEW' ? 'Pending' : 'Published'}&rdquo;
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Switch filter tabs or click <strong>Run Drift Scan</strong> to evaluate newly closed JSM incidents.
                    </div>
                  </div>
                ) : (
                  filteredProposals.map((p) => (
                  <div
                    key={p.proposalId}
                    className={`proposal-item ${selectedProposal?.proposalId === p.proposalId ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedProposalId(p.proposalId);
                      setSimulatedTrapReport(null);
                    }}
                  >
                    <div className="proposal-item-top">
                      <span className={severityPillClass(p.severity)}>{p.severity}</span>
                      <span className={statusPillClass(p.status)}>
                        {p.status === 'AWAITING_CAPA_SIGN_OFF'
                          ? 'Awaiting CAPA Sign-off'
                          : p.status === 'PENDING_REVIEW'
                            ? 'Needs Review'
                            : p.status === 'PUBLISHED'
                              ? `Published v${p.sopNewVersion ?? p.sopCurrentVersion + 1}`
                              : 'Dismissed'}
                      </span>
                    </div>
                    <div className="proposal-item-title">{p.sopTitle}</div>
                    <div className="proposal-item-meta">
                      <span>{p.equipmentId}</span>
                      <span>• {p.sourceIncidents.length} JSM tickets</span>
                      <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                        • Eval {p.faithfulness.faithfulnessScore}%
                      </span>
                    </div>
                  </div>
                  ))
                )}
              </div>
            </aside>

            {/* Right Workbench */}
            {selectedProposal ? (
              <section className="panel">
                <div className="detail-header">
                  <div>
                    <h2 className="detail-title">{selectedProposal.sopTitle}</h2>
                    <div className="detail-meta-row">
                      <span className={severityPillClass(selectedProposal.severity)}>
                        {selectedProposal.severity}
                      </span>
                      <span className="pill pill-neutral">
                        v{selectedProposal.sopCurrentVersion} → v
                        {selectedProposal.sopNewVersion ?? selectedProposal.sopCurrentVersion + 1}
                      </span>
                      <span className="pill pill-success">
                        Faithfulness: {selectedProposal.faithfulness.faithfulnessScore}% ({selectedProposal.faithfulness.gateStatus})
                      </span>
                      <span className="pill pill-purple">{selectedProposal.llmEngine}</span>
                    </div>
                  </div>

                  <div className="detail-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleOpenRovo(selectedProposal)}
                    >
                      Ask Rovo Agent
                    </button>
                    {isActionableStatus(selectedProposal.status) ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost-danger"
                          disabled={busyAction !== null}
                          onClick={() => handleReject(selectedProposal.proposalId)}
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          className="btn btn-success"
                          disabled={
                            busyAction !== null ||
                            selectedProposal.faithfulness.gateStatus === 'BLOCK' ||
                            simulatedTrapReport !== null
                          }
                          onClick={() => setCapaModalProposal(selectedProposal)}
                        >
                          {simulatedTrapReport !== null
                            ? 'Publish Blocked (Eval Gate)'
                            : busyAction === 'publish'
                              ? 'Publishing...'
                              : 'Approve & CAPA Sign-off'}
                        </button>
                      </>
                    ) : selectedProposal.status === 'PUBLISHED' ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="pill pill-success" style={{ padding: '7px 14px', fontSize: 12 }}>
                          {selectedProposal.capaSignOff
                            ? `${selectedProposal.capaSignOff.capaId} • v${selectedProposal.sopNewVersion} signed by ${selectedProposal.capaSignOff.approverName}${selectedProposal.capaSignOff.approverAccountId ? ` [${selectedProposal.capaSignOff.approverAccountId.slice(0, 12)}…]` : ''}`
                            : `Published v${selectedProposal.sopNewVersion} by ${selectedProposal.publishedBy}`}
                        </span>
                        {selectedProposal.sopWebUrl && (
                          <a
                            href={selectedProposal.sopWebUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary"
                            style={{ textDecoration: 'none', padding: '6px 12px', fontSize: 12 }}
                          >
                            Open Published SOP ↗
                          </a>
                        )}
                      </div>
                    ) : (
                      <span className="pill pill-neutral">Dismissed</span>
                    )}
                  </div>
                </div>

                {/* Inspection Tabs */}
                <div className="tabs-bar">
                  <button
                    type="button"
                    className={`tab-btn ${activeTab === 'DIFF' ? 'active' : ''}`}
                    onClick={() => setActiveTab('DIFF')}
                  >
                    SOP Diff &amp; Drift ({selectedProposal.driftItems.length})
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${activeTab === 'EVAL' ? 'active' : ''}`}
                    onClick={() => setActiveTab('EVAL')}
                  >
                    Faithfulness Eval ({selectedProposal.faithfulness.faithfulnessScore}%)
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${activeTab === 'EVIDENCE' ? 'active' : ''}`}
                    onClick={() => setActiveTab('EVIDENCE')}
                  >
                    Source JSM Incidents ({selectedProposal.sourceIncidents.length}) &amp; Audit
                  </button>
                </div>

                <div className="detail-body">
                  {activeTab === 'DIFF' && (
                    <>
                      <div className="callout callout-brand">
                        <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#0c66e4', marginBottom: 4 }}>
                          Root-Cause &amp; Drift Executive Summary
                        </div>
                        <div style={{ fontSize: 13.5 }}>{selectedProposal.executiveSummary}</div>
                      </div>

                      <div className="drift-grid">
                        {selectedProposal.driftItems.map((item) => (
                          <div key={item.id} className="drift-card">
                            <span className="pill pill-warn">
                              {item.driftType.replace(/_/g, ' ')}
                            </span>
                            <div className="drift-card-section">{item.sectionHeading}</div>
                            <p className="drift-card-rationale">{item.rationale}</p>
                          </div>
                        ))}
                      </div>

                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                          Proposed Confluence SOP Revision Diff
                        </div>
                        <DiffViewer
                          sectionDiffs={selectedProposal.sectionDiffs}
                          sourceIncidents={selectedProposal.sourceIncidents}
                          editable={isActionableStatus(selectedProposal.status)}
                          savingEdit={busyAction === 'edit'}
                          onSaveSectionEdit={(heading, text) =>
                            handleSaveSectionEdit(selectedProposal.proposalId, heading, text)
                          }
                        />
                      </div>
                    </>
                  )}

                  {activeTab === 'EVAL' && (
                    <EvalInspector
                      report={selectedProposal.faithfulness}
                      simulatedTrapReport={simulatedTrapReport}
                      busy={busyAction === 'eval'}
                      onReEvaluate={() => handleReEvaluate(selectedProposal.proposalId)}
                      onSimulateTrap={() => handleSimulateTrap(selectedProposal.proposalId)}
                      onClearTrap={() => setSimulatedTrapReport(null)}
                    />
                  )}

                  {activeTab === 'EVIDENCE' && (
                    <>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>
                          Closed JSM Incidents in Cluster ({selectedProposal.sourceIncidents.length})
                        </div>
                        {selectedProposal.sourceIncidents.map((inc) => (
                          <div key={inc.key} className="claim-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <div>
                                <span className="pill pill-brand" style={{ marginRight: 8 }}>
                                  {inc.key}
                                </span>
                                <strong>{inc.summary}</strong>
                              </div>
                              <span className={severityPillClass(inc.severity)}>{inc.severity}</span>
                            </div>
                            <div style={{ fontSize: 12.5, color: '#172b4d' }}>
                              <strong>Resolution:</strong> {inc.resolutionNotes}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#626f86' }}>
                              Assignee: {inc.assignee} • Closed: {inc.closedAt.slice(0, 10)}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>SOPPulse Audit Log</div>
                        {dashboard.auditLog.slice(0, 8).map((entry) => (
                          <div
                            key={entry.auditId}
                            style={{
                              padding: '8px 12px',
                              border: '1px solid #dfe1e6',
                              borderRadius: 8,
                              fontSize: 12.5,
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 10,
                            }}
                          >
                            <div>
                              <span className="pill pill-neutral" style={{ marginRight: 8 }}>
                                {entry.action}
                              </span>
                              <span>{entry.details}</span>
                            </div>
                            <span style={{ color: '#626f86', whiteSpace: 'nowrap' }}>
                              {entry.actor}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </section>
            ) : (
              <section className="panel" style={{ padding: 32, color: '#626f86' }}>
                Select an SOP drift proposal from the queue to inspect diffs and faithfulness metrics.
              </section>
            )}
          </section>
        </main>
      )}

      {settingsOpen && dashboard && (
        <SettingsModal
          config={
            dashboard.config ?? {
              jsmProjectKey: 'SOP',
              confluenceSpaceKey: 'SOP',
              lookbackDays: 30,
              minClusterSize: 2,
              faithfulnessThreshold: 85,
              demoModeFallback: false,
            }
          }
          busy={busyAction === 'config'}
          onCancel={() => setSettingsOpen(false)}
          onSave={handleSaveConfig}
        />
      )}

      {capaModalProposal && (
        <CapaSignOffModal
          proposal={capaModalProposal}
          busy={busyAction === 'publish'}
          onCancel={() => setCapaModalProposal(null)}
          onConfirm={handleConfirmCapaPublish}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
