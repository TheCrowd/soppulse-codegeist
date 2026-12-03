import React, { useEffect, useState } from 'react';
import { apiDraftPatchForIssue, apiGetIssueDrift } from '../bridgeClient';
import type { IssueDriftContext } from '../types';

interface JsmDriftPanelProps {
  issueKey: string;
  isForgeRuntime: boolean;
}

export const JsmDriftPanel: React.FC<JsmDriftPanelProps> = ({ issueKey, isForgeRuntime }) => {
  const [ctx, setCtx] = useState<IssueDriftContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [drafting, setDrafting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiGetIssueDrift(isForgeRuntime, issueKey)
      .then((res) => setCtx(res))
      .finally(() => setLoading(false));
  }, [issueKey, isForgeRuntime]);

  const handleDraftPatch = async () => {
    if (!ctx?.incident) return;
    setDrafting(true);
    try {
      const updated = await apiDraftPatchForIssue(
        isForgeRuntime,
        ctx.incident.key,
        ctx.matchedSop?.pageId
      );
      setCtx(updated);
      setNotice('SOP revision draft refreshed and queued in Confluence SOPPulse Command Center.');
    } finally {
      setDrafting(false);
    }
  };

  if (loading) {
    return <div className="jsm-panel-shell">Analyzing Confluence SOP drift for {issueKey}...</div>;
  }

  if (!ctx?.incident) {
    return <div className="jsm-panel-shell">No incident context found for {issueKey}.</div>;
  }

  const prop = ctx.existingProposal;

  return (
    <div className="jsm-panel-shell">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="pill pill-purple">SOPPulse Drift Check</span>
          <span className="pill pill-neutral">{ctx.incident.equipmentId}</span>
        </div>
        {prop && (
          <span
            className={
              prop.status === 'PUBLISHED'
                ? 'pill pill-success'
                : prop.faithfulness.gateStatus === 'PASS'
                  ? 'pill pill-brand'
                  : 'pill pill-warn'
            }
          >
            {prop.status === 'PUBLISHED'
              ? `SOP Healed (v${prop.sopNewVersion})`
              : `Faithfulness Eval: ${prop.faithfulness.faithfulnessScore}% (${prop.faithfulness.gateStatus})`}
          </span>
        )}
      </div>

      {ctx.matchedSop ? (
        <div className="callout callout-brand" style={{ padding: '10px 12px' }}>
          <div style={{ fontSize: 12, color: '#44546f', fontWeight: 600 }}>
            Matched Confluence SOP ({Math.round(ctx.matchConfidence * 100)}% relevance • {ctx.relatedIncidentCount} recurring JSM tickets)
          </div>
          <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2 }}>
            {ctx.matchedSop.title} (v{ctx.matchedSop.version})
          </div>
          {prop && (
            <div style={{ fontSize: 12.5, color: '#172b4d', marginTop: 6 }}>
              {prop.executiveSummary}
            </div>
          )}
        </div>
      ) : (
        <div className="callout">No matching Confluence SOP found for {ctx.incident.equipmentId}.</div>
      )}

      {prop && prop.driftItems.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#44546f' }}>
            Detected SOP Gaps ({prop.driftItems.length}):
          </div>
          {prop.driftItems.map((d) => (
            <div key={d.id} className="drift-card" style={{ padding: '8px 10px' }}>
              <span className="pill pill-warn" style={{ marginBottom: 4 }}>
                {d.driftType.replace(/_/g, ' ')}
              </span>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{d.sectionHeading}</div>
              <div style={{ fontSize: 12, color: '#44546f' }}>{d.proposedText}</div>
            </div>
          ))}
        </div>
      )}

      {notice && <div className="callout callout-success" style={{ padding: '8px 12px', fontSize: 12 }}>{notice}</div>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={drafting}
          onClick={handleDraftPatch}
        >
          {drafting ? 'Generating SOP Draft...' : prop ? 'Refresh SOP Revision Draft' : 'Draft Confluence SOP Patch'}
        </button>
        <span style={{ fontSize: 11.5, color: '#626f86' }}>
          Zero Data Egress • Review & 1-Click Publish in Confluence Command Center
        </span>
      </div>
    </div>
  );
};
