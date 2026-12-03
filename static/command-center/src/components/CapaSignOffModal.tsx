import React, { useState } from 'react';
import type { PublishCapaPayload } from '../bridgeClient';
import type { ComplianceFramework, SopProposal } from '../types';

interface CapaSignOffModalProps {
  proposal: SopProposal;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (payload: PublishCapaPayload) => void;
}

export const CapaSignOffModal: React.FC<CapaSignOffModalProps> = ({
  proposal,
  busy,
  onCancel,
  onConfirm,
}) => {
  const defaultCapaId = `CAPA-2026-${proposal.equipmentId.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase()}`;

  const [capaId, setCapaId] = useState(defaultCapaId);
  const [framework, setFramework] = useState<ComplianceFramework>('ISO_9001_IATF_16949');
  const [approverName, setApproverName] = useState('Operations Supervisor');
  const [approverRole, setApproverRole] = useState('Plant Reliability & QA Lead');
  const [attested, setAttested] = useState(false);

  const canSubmit = !busy && attested && capaId.trim().length > 0 && approverName.trim().length > 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="capa-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <span className="pill pill-purple" style={{ marginBottom: 6 }}>
              Controlled CAPA Electronic Sign-off
            </span>
            <h3 id="capa-modal-title" style={{ margin: 0, fontSize: 16 }}>
              Publish {proposal.sopTitle} (v{proposal.sopCurrentVersion} → v{proposal.sopCurrentVersion + 1})
            </h3>
          </div>
          <button type="button" className="btn btn-secondary" style={{ padding: '4px 10px' }} onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="callout callout-success" style={{ padding: '10px 12px', fontSize: 12.5 }}>
            <strong>Faithfulness Eval Gate: {proposal.faithfulness.gateStatus}</strong> •{' '}
            {proposal.faithfulness.faithfulnessScore}% Grounded ({proposal.faithfulness.supportedClaims}/
            {proposal.faithfulness.totalClaims} claims verified) •{' '}
            Sources: {proposal.sourceIncidents.map((i) => i.key).join(', ')}
          </div>

          <div className="form-grid">
            <label className="form-field">
              <span>CAPA Reference ID</span>
              <input
                type="text"
                value={capaId}
                onChange={(e) => setCapaId(e.target.value)}
                placeholder="e.g. CAPA-2026-CNC400"
              />
            </label>

            <label className="form-field">
              <span>Compliance Framework</span>
              <select
                value={framework}
                onChange={(e) => setFramework(e.target.value as ComplianceFramework)}
              >
                <option value="ISO_9001_IATF_16949">ISO 9001 / IATF 16949 (Manufacturing &amp; Automotive)</option>
                <option value="ISO_13485_FDA_CAPA">ISO 13485 / FDA 21 CFR 820 (Medical Devices CAPA)</option>
                <option value="GENERAL_OPS">General Controlled Field Operations SOP</option>
              </select>
            </label>

            <label className="form-field">
              <span>Approving Supervisor Name</span>
              <input
                type="text"
                value={approverName}
                onChange={(e) => setApproverName(e.target.value)}
                placeholder="Full name"
              />
            </label>

            <label className="form-field">
              <span>Supervisor Title / Role</span>
              <input
                type="text"
                value={approverRole}
                onChange={(e) => setApproverRole(e.target.value)}
                placeholder="e.g. Plant Reliability & QA Lead"
              />
            </label>
          </div>

          <label className="attestation-box">
            <input
              type="checkbox"
              checked={attested}
              onChange={(e) => setAttested(e.target.checked)}
            />
            <span>
              <strong>Controlled SOP Attestation:</strong> I confirm that I have reviewed the section diff,
              source JSM incident evidence, and Claim-Level Faithfulness Eval report, and I authorize publishing
              this revision as an audited CAPA update in Confluence.
            </span>
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-success"
            disabled={!canSubmit}
            onClick={() =>
              onConfirm({
                proposalId: proposal.proposalId,
                approvedBy: approverName.trim(),
                approverRole: approverRole.trim(),
                capaId: capaId.trim(),
                complianceFramework: framework,
                verificationAttestation: attested,
              })
            }
          >
            {busy ? 'Signing & Publishing...' : 'Sign & Publish Controlled SOP'}
          </button>
        </div>
      </div>
    </div>
  );
};
