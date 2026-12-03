import React from 'react';
import type { SopProposal, SopSummary } from '../types';

interface SopHealthMatrixProps {
  sops: SopSummary[];
  proposals: SopProposal[];
  selectedProposalId: string | null;
  onSelectProposal: (proposalId: string) => void;
}

export const SopHealthMatrix: React.FC<SopHealthMatrixProps> = ({
  sops,
  proposals,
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 className="panel-title">Plant SOP Health Coverage Matrix</h2>
          <span className={coveragePct === 100 ? 'pill pill-success' : 'pill pill-brand'}>
            {healthyCount} / {sops.length} SOPs Up-to-Date ({coveragePct}%)
          </span>
        </div>
        <span style={{ fontSize: 12, color: '#626f86' }}>
          Click any SOP card with detected drift to inspect diffs &amp; sign off CAPA updates
        </span>
      </div>

      <div className="sop-matrix-grid">
        {sops.map((sop) => {
          const prop = proposalByPageId.get(sop.pageId);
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
                <span style={{ fontSize: 11, fontWeight: 700, color: '#626f86' }}>
                  v{isHealed ? (prop?.sopNewVersion ?? sop.version) : sop.version}
                </span>
              </div>
              <div className="sop-health-title">{sop.title}</div>
              <div className="sop-health-meta">
                {isDrifted && prop ? (
                  <>
                    <span>{prop.driftItems.length} gaps detected</span>
                    <span style={{ color: '#1f845a', fontWeight: 700 }}>
                      Eval {prop.faithfulness.faithfulnessScore}%
                    </span>
                  </>
                ) : isHealed && prop ? (
                  <>
                    <span>{prop.capaSignOff?.capaId ?? 'CAPA Published'}</span>
                    <span style={{ color: '#1f845a', fontWeight: 700 }}>Verified</span>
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
