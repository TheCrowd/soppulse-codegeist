import React, { useState } from 'react';
import type { AppConfig } from '../types';

interface SettingsModalProps {
  config: AppConfig;
  busy: boolean;
  onCancel: () => void;
  onSave: (updated: Partial<AppConfig>) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  config,
  busy,
  onCancel,
  onSave,
}) => {
  const [jsmProjectKey, setJsmProjectKey] = useState(config.jsmProjectKey);
  const [confluenceSpaceKey, setConfluenceSpaceKey] = useState(config.confluenceSpaceKey);
  const [lookbackDays, setLookbackDays] = useState(config.lookbackDays);
  const [minClusterSize, setMinClusterSize] = useState(config.minClusterSize);
  const [faithfulnessThreshold, setFaithfulnessThreshold] = useState(config.faithfulnessThreshold);
  const [demoModeFallback, setDemoModeFallback] = useState(config.demoModeFallback);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <span className="pill pill-brand" style={{ marginBottom: 6 }}>
              Workspace Configuration
            </span>
            <h3 id="settings-modal-title" style={{ margin: 0, fontSize: 16 }}>
              SOPPulse Scan &amp; Eval Gate Settings
            </h3>
          </div>
          <button type="button" className="btn btn-secondary" style={{ padding: '4px 10px' }} onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <label className="form-field">
              <span>JSM Project Key</span>
              <input
                type="text"
                value={jsmProjectKey}
                onChange={(e) => setJsmProjectKey(e.target.value.toUpperCase())}
                placeholder="e.g. SOP or OPS"
              />
            </label>

            <label className="form-field">
              <span>Confluence SOP Space Key</span>
              <input
                type="text"
                value={confluenceSpaceKey}
                onChange={(e) => setConfluenceSpaceKey(e.target.value.toUpperCase())}
                placeholder="e.g. SOP"
              />
            </label>

            <label className="form-field">
              <span>Incident Lookback Window (Days)</span>
              <input
                type="number"
                min={1}
                max={365}
                value={lookbackDays}
                onChange={(e) => setLookbackDays(Number(e.target.value) || 30)}
              />
            </label>

            <label className="form-field">
              <span>Min Recurring Tickets per Cluster</span>
              <input
                type="number"
                min={1}
                max={20}
                value={minClusterSize}
                onChange={(e) => setMinClusterSize(Number(e.target.value) || 2)}
              />
            </label>

            <label className="form-field" style={{ gridColumn: '1 / -1' }}>
              <span>Faithfulness Eval Publish Gate Threshold ({faithfulnessThreshold}% — min 70% enforced)</span>
              <input
                type="range"
                min={70}
                max={100}
                step={5}
                value={Math.max(70, faithfulnessThreshold)}
                onChange={(e) => setFaithfulnessThreshold(Math.max(70, Number(e.target.value)))}
              />
            </label>
          </div>

          <label className="attestation-box">
            <input
              type="checkbox"
              checked={demoModeFallback}
              onChange={(e) => setDemoModeFallback(e.target.checked)}
            />
            <span>
              <strong>Smart Factory Demo Fallback:</strong> Automatically load built-in CNC/Pump/PLC
              demo dataset if the target JSM project or Confluence space has no tickets/SOPs yet.
            </span>
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !jsmProjectKey.trim() || !confluenceSpaceKey.trim()}
            onClick={() =>
              onSave({
                jsmProjectKey: jsmProjectKey.trim(),
                confluenceSpaceKey: confluenceSpaceKey.trim(),
                lookbackDays,
                minClusterSize,
                faithfulnessThreshold,
                demoModeFallback,
              })
            }
          >
            {busy ? 'Saving & Re-Scanning...' : 'Save & Re-Scan Site'}
          </button>
        </div>
      </div>
    </div>
  );
};
