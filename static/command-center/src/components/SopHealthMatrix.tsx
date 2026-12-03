import React from 'react';
import type { SopEffectivenessRecord, SopProposal, SopSummary } from '../types';

interface SopHealthMatrixProps {
  sops: SopSummary[];
  proposals: SopProposal[];
  effectivenessBySopPageId?: Record<string, SopEffectivenessRecord>;
  selectedProposalId: string | null;
  onSelectProposal: (proposalId: string) => void;
}

function renderEffectivenessBadge(eff?: SopEffectivenessRecord) {
  if (!eff) return null;
  if (eff.status === 'VERIFIED_REDUCTION' && eff.recurrenceDeltaPct !== null) {
    const drop = Math.abs(eff.recurrenceDeltaPct);
    return (
      <span
        className="pill pill-success"
        title={`ISO 9001/13485 CAPA Effectiveness (${eff.windowDays}d pre vs ${eff.windowDays}d post v${eff.publishedVersion}): ${eff.prePublishIncidents} -> ${eff.postPublishIncidents} incidents`}
      >
        Recurrence ↓ {drop}% ({eff.prePublishIncidents}→{eff.postPublishIncidents})
      </span>
    );
  }
  if (eff.status === 'REGRESSION' && eff.recurrenceDeltaPct !== null) {
    return (
      <span
        className="pill pill-danger"
        title={`Post-CAPA recurrence increased (${eff.prePublishIncidents} -> ${eff.postPublishIncidents} over ${eff.windowDays}d) — open follow-up CAPA`}
      >
        Recurrence ↑ {eff.recurrenceDeltaPct}% ({eff.prePublishIncidents}→{eff.postPublishIncidents})
      </span>
    );
  }
  if (eff.status === 'MONITORING') {
    return (
      <span
        className="pill pill-brand"
        title={`CAPA effectiveness check active (${eff.windowDays}d window after v${eff.publishedVersion}): ${eff.postPublishIncidents} post-publish incidents`}
      >
        CAPA Monitoring ({eff.postPublishIncidents} post-v{eff.publishedVersion})
      </span>
    );
  }
  return (
    <span
      className="pill pill-neutral"
      title={`Baseline before CAPA publication: ${eff.prePublishIncidents} recurring JSM incident(s)`}
    >
      Pre-CAPA: {eff.prePublishIncidents} JSM
    </span>
  );
}

export const SopHealthMatrix: React.FC<SopHealthMatrixProps> = ({
  sops,
  proposals,
  effectivenessBySopPageId,
  selectedProposalId,
  onSelectProposal,
}) => {
  if (!sops || sops.length === 0) return null;

  const proposalByPageId = new Map(proposals.map((p) => [p.sopPageId, p]));
  const healthyCount = sops.filter((s) => {
    const p = proposalByPageId.get(s.pageId);
    return !p || p.status === 'PUBLISHED';
  }).length;
  const coveragePct = Math.round((healthyCount / sops.length) * 100);

  return (
    <section className="panel" style={{ padding: '14px 18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="panel-title">Plant SOP Health &amp; CAPA Effectiveness Matrix</h2>
          <span className={coveragePct === 100 ? 'pill pill-success' : 'pill pill-brand'}>
            {healthyCount} / {sops.length} SOPs Up-to-Date ({coveragePct}%)
          </span>
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Tracks pre- vs. post-CAPA incident recurrence (ISO 9001 / 13485 Effectiveness Check)
        </span>
      </div>

      <div className="sop-matrix-grid">
        {sops.map((sop) => {
          const prop = proposalByPageId.get(sop.pageId);
          const eff = effectivenessBySopPageId?.[sop.pageId];
          const isDrifted =
            prop && (prop.status === 'PENDING_REVIEW' || prop.status === 'AWAITING_CAPA_SIGN_OFF');
          const isHealed = prop && prop.status === 'PUBLISHED';
          const isSelected = Boolean(prop && prop.proposalId === selectedProposalId);

          const cardClass = [
            'sop-health-card',
            isDrifted ? 'state-drifted' : isHealed ? 'state-healed' : 'state-healthy',
            isSelected ? 'is-selected' : '',
            prop ? 'clickable' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={sop.pageId}
              className={cardClass}
              onClick={() => prop && onSelectProposal(prop.proposalId)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <span
                  className={
                    isDrifted
                      ? 'pill pill-danger'
                      : isHealed
                        ? 'pill pill-success'
                        : 'pill pill-success'
                  }
                >
                  {isDrifted
                    ? `DRIFT (${prop.sourceIncidents.length} JSM)`
                    : isHealed
                      ? `HEALED v${prop.sopNewVersion ?? sop.version + 1}`
                      : 'HEALTHY BASELINE'}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                  v{isHealed ? (prop?.sopNewVersion ?? sop.version) : sop.version}
                </span>
              </div>
              <div className="sop-health-title">{sop.title}</div>
              {eff && (
                <div style={{ margin: '6px 0 8px' }}>
                  {renderEffectivenessBadge(eff)}
                </div>
              )}
              <div className="sop-health-meta">
                {isDrifted && prop ? (
                  <>
                    <span>{prop.driftItems.length} gaps detected</span>
                    <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                      Eval {prop.faithfulness.faithfulnessScore}%
                    </span>
                  </>
                ) : isHealed && prop ? (
                  <>
                    <span>{prop.capaSignOff?.capaId ?? 'CAPA Published'}</span>
                    <span style={{ color: 'var(--success)', fontWeight: 700 }}>Verified</span>
                  </>
                ) : (
                  <>
                    <span>0 recurring drift incidents</span>
                    <span>Aligned</span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
