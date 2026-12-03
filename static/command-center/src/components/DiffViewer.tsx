import React, { useState } from 'react';
import type { IncidentTicket, SectionDiff } from '../types';

interface DiffViewerProps {
  sectionDiffs: SectionDiff[];
  sourceIncidents: IncidentTicket[];
  editable?: boolean;
  savingEdit?: boolean;
  onSaveSectionEdit?: (sectionHeading: string, proposedText: string) => Promise<void>;
}

function renderLineWithCitations(
  content: string,
  onSelectCitation: (key: string) => void
): React.ReactNode {
  const parts = content.split(/(\[[A-Z][A-Z0-9]+-\d+\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[([A-Z][A-Z0-9]+-\d+)\]$/);
    if (match) {
      const ticketKey = match[1];
      return (
        <button
          key={`${ticketKey}-${idx}`}
          type="button"
          className="citation-chip"
          title={`Inspect evidence from JSM ticket ${ticketKey}`}
          onClick={() => onSelectCitation(ticketKey)}
        >
          {ticketKey}
        </button>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  sectionDiffs,
  sourceIncidents,
  editable = false,
  savingEdit = false,
  onSaveSectionEdit,
}) => {
  const [viewMode, setViewMode] = useState<'SPLIT' | 'UNIFIED'>('SPLIT');
  const [selectedTicketKey, setSelectedTicketKey] = useState<string | null>(null);
  const [editingHeading, setEditingHeading] = useState<string | null>(null);
  const [draftBuffer, setDraftBuffer] = useState<string>('');

  const changedSections = sectionDiffs.filter((s) => s.hasChanges);

  const inspectedIncident = selectedTicketKey
    ? sourceIncidents.find((i) => i.key.toUpperCase() === selectedTicketKey.toUpperCase())
    : null;

  const beginEdit = (section: SectionDiff) => {
    setEditingHeading(section.sectionHeading);
    setDraftBuffer(
      section.proposedText ||
        section.lines
          .filter((l) => l.type !== 'removed')
          .map((l) => l.content)
          .join('\n')
    );
  };

  const handleSave = async (heading: string) => {
    if (!onSaveSectionEdit) return;
    await onSaveSectionEdit(heading, draftBuffer);
    setEditingHeading(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* View Mode Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#626f86' }}>
          Click any blue JSM badge to inspect source field ticket evidence{editable ? ' • Click Edit Section for Human-in-the-Loop refinement + live Sonnet 5.5 Re-Eval' : ''}
        </span>
        <div className="segmented-toggle" role="group" aria-label="Diff view mode">
          <button
            type="button"
            className={`segmented-btn ${viewMode === 'SPLIT' ? 'active' : ''}`}
            onClick={() => setViewMode('SPLIT')}
          >
            Side-by-Side Split
          </button>
          <button
            type="button"
            className={`segmented-btn ${viewMode === 'UNIFIED' ? 'active' : ''}`}
            onClick={() => setViewMode('UNIFIED')}
          >
            Unified Diff
          </button>
        </div>
      </div>

      {inspectedIncident && (
        <div className="evidence-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div>
              <span className="pill pill-brand" style={{ marginRight: 8 }}>
                JSM Evidence • {inspectedIncident.key}
              </span>
              <strong>{inspectedIncident.summary}</strong>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setSelectedTicketKey(null)}
            >
              Close
            </button>
          </div>
          <div style={{ fontSize: 13, color: '#172b4d', marginBottom: 6 }}>
            <strong>Verified Field Resolution:</strong> {inspectedIncident.resolutionNotes}
          </div>
          {inspectedIncident.comments.length > 0 && (
            <div style={{ fontSize: 12, color: '#44546f' }}>
              <strong>Field Engineer Note ({inspectedIncident.comments[0].author}):</strong>{' '}
              {inspectedIncident.comments[0].body}
            </div>
          )}
        </div>
      )}

      {changedSections.length === 0 ? (
        <div className="callout">No textual changes detected in SOP sections.</div>
      ) : (
        changedSections.map((section) => {
          const isEditing = editingHeading === section.sectionHeading;
          const oldLines = section.lines.filter((l) => l.type !== 'added');
          const newLines = section.lines.filter((l) => l.type !== 'removed');

          return (
            <div key={section.sectionHeading} className="diff-section">
              <div className="diff-section-header">
                <span>{section.sectionHeading}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill pill-success">+{section.addedCount} added</span>
                  {section.removedCount > 0 && (
                    <span className="pill pill-danger">-{section.removedCount} removed</span>
                  )}
                  {editable && onSaveSectionEdit && !isEditing && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '3px 9px', fontSize: 11.5 }}
                      onClick={() => beginEdit(section)}
                    >
                      Edit Section
                    </button>
                  )}
                </div>
              </div>

              {isEditing ? (
                <div className="inline-editor-box">
                  <div style={{ fontSize: 12, color: '#44546f', marginBottom: 6 }}>
                    <strong>Human-in-the-Loop Section Editor:</strong> Keep <code>[TICKET-KEY]</code> citations intact. Saving immediately re-runs the Faithfulness Eval Gate (Claude Sonnet 5.5 Judge + deterministic parameter guardrail).
                  </div>
                  <textarea
                    className="inline-editor-textarea"
                    rows={6}
                    value={draftBuffer}
                    onChange={(e) => setDraftBuffer(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={savingEdit}
                      onClick={() => setEditingHeading(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={savingEdit || draftBuffer.trim().length === 0}
                      onClick={() => void handleSave(section.sectionHeading)}
                    >
                      {savingEdit ? 'Re-Evaluating with Sonnet 5.5...' : 'Save & Re-Run Eval Gate'}
                    </button>
                  </div>
                </div>
              ) : viewMode === 'SPLIT' ? (
                <div className="split-diff-grid">
                  <div className="split-diff-col">
                    <div className="split-diff-col-title removed-header">
                      Current Confluence SOP (Outdated)
                    </div>
                    <div className="diff-lines">
                      {oldLines.map((line, idx) => (
                        <div key={idx} className={`diff-line ${line.type}`}>
                          <span className="diff-lineno">{line.oldLineNumber ?? ''}</span>
                          <span className="diff-sign">{line.type === 'removed' ? '-' : ' '}</span>
                          <span>{line.content}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="split-diff-col">
                    <div className="split-diff-col-title added-header">
                      Proposed Self-Healed SOP (Evidence-Cited)
                    </div>
                    <div className="diff-lines">
                      {newLines.map((line, idx) => (
                        <div key={idx} className={`diff-line ${line.type}`}>
                          <span className="diff-lineno">{line.newLineNumber ?? ''}</span>
                          <span className="diff-sign">{line.type === 'added' ? '+' : ' '}</span>
                          <span>{renderLineWithCitations(line.content, setSelectedTicketKey)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="diff-lines">
                  {section.lines.map((line, idx) => (
                    <div key={idx} className={`diff-line ${line.type}`}>
                      <span className="diff-lineno">
                        {line.type === 'removed'
                          ? line.oldLineNumber
                          : line.newLineNumber ?? line.oldLineNumber}
                      </span>
                      <span className="diff-sign">
                        {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                      </span>
                      <span>{renderLineWithCitations(line.content, setSelectedTicketKey)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
