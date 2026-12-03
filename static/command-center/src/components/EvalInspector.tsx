import React from 'react';
import type { ClaimVerdict, FaithfulnessReport } from '../types';

interface EvalInspectorProps {
  report: FaithfulnessReport;
  simulatedTrapReport: FaithfulnessReport | null;
  onReEvaluate: () => void;
  onSimulateTrap: () => void;
  onClearTrap: () => void;
  busy: boolean;
}

function verdictPillClass(verdict: ClaimVerdict): string {
  switch (verdict) {
    case 'SUPPORTED':
      return 'pill pill-success';
    case 'PARTIALLY_SUPPORTED':
      return 'pill pill-warn';
    default:
      return 'pill pill-danger';
  }
}

export const EvalInspector: React.FC<EvalInspectorProps> = ({
  report,
  simulatedTrapReport,
  onReEvaluate,
  onSimulateTrap,
  onClearTrap,
  busy,
}) => {
  const activeReport = simulatedTrapReport ?? report;
  const isTrapActive = simulatedTrapReport !== null;

  const gateCalloutClass =
    activeReport.gateStatus === 'PASS'
      ? 'callout callout-success'
      : activeReport.gateStatus === 'BLOCK'
        ? 'callout callout-danger'
        : 'callout';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {isTrapActive && (
        <div className="callout callout-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <strong>LIVE HALLUCINATION STRESS-TEST ACTIVE</strong> — Injected fabricated parameters
            (<code>51 C</code>, <code>42 Nm</code>, <code>#OR-999-PTFE</code>) and fake ticket{' '}
            <code>[SOP-999]</code>. The Faithfulness Eval Gate immediately locked publication.
          </div>
          <button type="button" className="btn btn-secondary" onClick={onClearTrap}>
            Restore Grounded Draft
          </button>
        </div>
      )}

      {activeReport.judgeUnavailable && (
        <div className="callout" style={{ background: '#fff7d6', borderColor: '#f5cd47', color: '#533f04' }}>
          <strong style={{ display: 'block', marginBottom: 4 }}>
            LLM Judge Unavailable — Running Deterministic-Only Mode (Gate Downgraded to {activeReport.gateStatus})
          </strong>
          <div style={{ fontSize: 12.5 }}>
            Independent semantic verification via Claude Sonnet 5.5 did not complete (
            <code>{activeReport.judgeErrorReason ?? 'judge unavailable'}</code>). Deterministic
            parameter/unit/citation/LOTO guardrails still ran, and Rovo/MCP auto-publish is locked
            until a supervisor reviews manually in Command Center.
          </div>
        </div>
      )}

      {(activeReport.singleSourceSpecs?.length ?? 0) > 0 && (
        <div className="callout callout-warn">
          <strong style={{ display: 'block', marginBottom: 4 }}>
            Single-Source Parameter Warning — Multi-Source Corroboration Required ({activeReport.singleSourceSpecs!.length} spec
            {activeReport.singleSourceSpecs!.length > 1 ? 's' : ''})
          </strong>
          <div style={{ fontSize: 12.5 }}>
            Parameter(s){' '}
            {activeReport.singleSourceSpecs!.map((spec) => (
              <code key={spec} style={{ marginRight: 6 }}>
                {spec}
              </code>
            ))}{' '}
            appeared in only <strong>1 ticket / 1 engineer</strong>. To protect against human typos
            or ticket prompt injection (customer/reporter comments are already excluded), gate status
            is held at <strong>{activeReport.gateStatus}</strong> until corroborated or verified by a
            supervisor.
          </div>
        </div>
      )}

      <div className={gateCalloutClass} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4 }}>
            Faithfulness Eval Gate: {activeReport.gateStatus} (Threshold ≥ {activeReport.gateThreshold}%)
          </div>
          <div style={{ fontSize: 12.5, opacity: 0.9 }}>
            Auditor Engine: <code>{activeReport.modelUsed}</code> • Every technical measurement, part code, and citation is verified strictly against closed JSM tickets.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!isTrapActive ? (
            <button
              type="button"
              className="btn btn-ghost-danger"
              disabled={busy}
              onClick={onSimulateTrap}
            >
              {busy ? 'Testing...' : 'Simulate Hallucination Trap'}
            </button>
          ) : (
            <button type="button" className="btn btn-success" onClick={onClearTrap}>
              Restore Grounded Draft
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onReEvaluate}
          >
            {busy ? 'Evaluating...' : 'Re-Run Eval'}
          </button>
        </div>
      </div>

      <div className="eval-summary-grid">
        <div className="eval-metric-card">
          <div className="kpi-label">Faithfulness Score</div>
          <div className="kpi-value" style={{ color: activeReport.faithfulnessScore >= activeReport.gateThreshold ? '#1f845a' : '#ae2e24' }}>
            {activeReport.faithfulnessScore}%
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${activeReport.faithfulnessScore}%`,
                background: activeReport.faithfulnessScore >= activeReport.gateThreshold ? '#1f845a' : '#ae2e24',
              }}
            />
          </div>
        </div>

        <div className="eval-metric-card">
          <div className="kpi-label">Citation Coverage</div>
          <div className="kpi-value">{activeReport.citationCoverage}%</div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${activeReport.citationCoverage}%`, background: '#0c66e4' }} />
          </div>
        </div>

        <div className="eval-metric-card">
          <div className="kpi-label">Supported Claims</div>
          <div className="kpi-value">
            {activeReport.supportedClaims} / {activeReport.totalClaims}
          </div>
          <div className="kpi-sub">Partial: {activeReport.partiallySupportedClaims}</div>
        </div>

        <div className="eval-metric-card">
          <div className="kpi-label">Hallucination Alerts</div>
          <div className="kpi-value" style={{ color: activeReport.hallucinationFlags.length === 0 ? '#1f845a' : '#ae2e24' }}>
            {activeReport.hallucinationFlags.length}
          </div>
          <div className="kpi-sub">
            Contradicted: {activeReport.contradictedClaims} • Unsupported: {activeReport.unsupportedClaims}
          </div>
        </div>
      </div>

      {activeReport.hallucinationFlags.length > 0 && (
        <div className="callout callout-danger">
          <strong style={{ display: 'block', marginBottom: 6 }}>Blocked Ungrounded Claims:</strong>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {activeReport.hallucinationFlags.map((flag, i) => (
              <li key={i} style={{ fontSize: 12.5 }}>
                {flag}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>
          Claim-by-Claim Grounding Verification ({activeReport.claims.length} atomic claims)
        </div>
        {activeReport.claims.map((claim) => (
          <div key={claim.claimId} className="claim-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className={verdictPillClass(claim.verdict)}>{claim.verdict}</span>
                {claim.corroborationStatus === 'SINGLE_SOURCE' && (
                  <span
                    className="pill pill-warn"
                    title="Parameter verified in only 1 JSM ticket / 1 engineer — double-check against typo or prompt injection"
                  >
                    SINGLE-SOURCE ({claim.corroboratingTicketCount ?? 1} ticket)
                  </span>
                )}
                {claim.corroborationStatus === 'CORROBORATED' && (
                  <span
                    className="pill pill-success"
                    title="Independently corroborated across >= 2 tickets or >= 2 distinct engineers"
                  >
                    CORROBORATED ({claim.corroboratingTicketCount ?? 2}+ sources)
                  </span>
                )}
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  {claim.sectionHeading}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {claim.citedKeys.length > 0 ? (
                  claim.citedKeys.map((k) => (
                    <span key={k} className="pill pill-brand">
                      {k}
                    </span>
                  ))
                ) : (
                  <span className="pill pill-warn">No Citation</span>
                )}
              </div>
            </div>
            <div style={{ fontSize: 13, color: '#172b4d', fontWeight: 500 }}>{claim.text}</div>
            <div className="claim-evidence">
              <strong>Matched JSM Evidence:</strong> {claim.matchedEvidence}
            </div>
            <div style={{ fontSize: 12, color: '#626f86' }}>
              <strong>Auditor Reasoning:</strong> {claim.reasoning}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
