export type SeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type ProposalStatus =
  | 'PENDING_REVIEW'
  | 'AWAITING_CAPA_SIGN_OFF'
  | 'PUBLISHED'
  | 'REJECTED';
export type EvalGateStatus = 'PASS' | 'WARN' | 'BLOCK';
export type ClaimVerdict = 'SUPPORTED' | 'PARTIALLY_SUPPORTED' | 'UNSUPPORTED' | 'CONTRADICTED';
export type ComplianceFramework = 'ISO_9001_IATF_16949' | 'ISO_13485_FDA_CAPA' | 'GENERAL_OPS';

export interface CapaSignOff {
  capaId: string;
  framework: ComplianceFramework;
  approverName: string;
  approverAccountId?: string;
  approverRole: string;
  verificationAttestation: boolean;
  signedAt: string;
}

export interface IncidentComment {
  author: string;
  body: string;
  createdAt: string;
  isInternal?: boolean;
  authorRole?: 'ASSIGNEE' | 'AGENT' | 'REPORTER' | 'CUSTOMER';
}

export interface IncidentTicket {
  id: string;
  key: string;
  summary: string;
  description: string;
  resolutionNotes: string;
  comments: IncidentComment[];
  equipmentId: string;
  component: string;
  labels: string[];
  severity: SeverityLevel;
  status: string;
  closedAt: string;
  assignee: string;
  reporter?: string;
  webUrl?: string;
}

export interface DriftItem {
  id: string;
  driftType: string;
  sectionHeading: string;
  currentText: string;
  proposedText: string;
  rationale: string;
  sourceIncidentKeys: string[];
}

export interface DiffLine {
  type: 'context' | 'removed' | 'added';
  oldLineNumber?: number;
  newLineNumber?: number;
  content: string;
  citedKeys: string[];
}

export interface SectionDiff {
  sectionHeading: string;
  hasChanges: boolean;
  originalText: string;
  proposedText: string;
  addedCount: number;
  removedCount: number;
  lines: DiffLine[];
}

export type CorroborationStatus = 'CORROBORATED' | 'SINGLE_SOURCE' | 'NOT_APPLICABLE';

export interface EvalClaim {
  claimId: string;
  text: string;
  sectionHeading: string;
  citedKeys: string[];
  verdict: ClaimVerdict;
  matchedEvidence: string;
  reasoning: string;
  corroborationStatus?: CorroborationStatus;
  corroboratingTicketCount?: number;
  corroboratingEngineerCount?: number;
  singleSourceSpecs?: string[];
}

export interface FaithfulnessReport {
  proposalId: string;
  evaluatedAt: string;
  modelUsed: string;
  judgeUnavailable?: boolean;
  judgeErrorReason?: string;
  totalClaims: number;
  supportedClaims: number;
  partiallySupportedClaims: number;
  unsupportedClaims: number;
  contradictedClaims: number;
  faithfulnessScore: number;
  citationCoverage: number;
  gateStatus: EvalGateStatus;
  gateThreshold: number;
  singleSourceCount?: number;
  singleSourceSpecs?: string[];
  corroborationWarnings?: string[];
  hallucinationFlags: string[];
  claims: EvalClaim[];
}

export interface SopProposal {
  proposalId: string;
  clusterId: string;
  clusterTitle: string;
  equipmentId: string;
  severity: SeverityLevel;
  sopPageId: string;
  sopTitle: string;
  sopCurrentVersion: number;
  sopNewVersion?: number;
  sopWebUrl?: string;
  status: ProposalStatus;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  publishedBy?: string;
  approvalRequestedAt?: string;
  approvalRequestedBy?: string;
  capaSignOff?: CapaSignOff;
  jsmBacklinksPosted?: number;
  rejectionReason?: string;
  executiveSummary: string;
  driftItems: DriftItem[];
  sectionDiffs: SectionDiff[];
  sourceIncidents: IncidentTicket[];
  faithfulness: FaithfulnessReport;
  llmEngine: string;
}

export interface AuditLogEntry {
  auditId: string;
  timestamp: string;
  action: string;
  actor: string;
  proposalId?: string;
  sopTitle?: string;
  details: string;
}

export interface AppConfig {
  jsmProjectKey: string;
  confluenceSpaceKey: string;
  lookbackDays: number;
  minClusterSize: number;
  faithfulnessThreshold: number;
  demoModeFallback: boolean;
}

export type ScanJobStage =
  | 'QUEUED'
  | 'FETCHING_JSM_AND_SOPS'
  | 'CLUSTERING_ROOT_CAUSES'
  | 'DRAFTING_WITH_HAIKU'
  | 'EVALUATING_WITH_SONNET_JUDGE'
  | 'COMPLETED'
  | 'FAILED';

export interface ActiveScanJob {
  jobId: string;
  stage: ScanJobStage;
  progressPercent: number;
  message: string;
  startedAt: string;
  updatedAt: string;
  incidentsScanned?: number;
  clustersFound?: number;
  errorMessage?: string;
}

export interface SopSummary {
  pageId: string;
  spaceKey: string;
  title: string;
  version: number;
  equipmentTags: string[];
  updatedAt: string;
}

export type CapaEffectivenessStatus =
  | 'VERIFIED_REDUCTION'
  | 'MONITORING'
  | 'REGRESSION'
  | 'NO_PUBLISHED_CAPA';

export interface SopEffectivenessRecord {
  sopPageId: string;
  sopTitle: string;
  equipmentId: string;
  status: CapaEffectivenessStatus;
  publishedVersion: number;
  publishedAt?: string;
  capaId?: string;
  windowDays: number;
  prePublishIncidents: number;
  postPublishIncidents: number;
  recurrenceDeltaPct: number | null;
}

export interface DashboardSnapshot {
  setupRequired?: boolean;
  errorMessage?: string;
  config?: AppConfig;
  proposals: SopProposal[];
  sops?: SopSummary[];
  effectivenessBySopPageId?: Record<string, SopEffectivenessRecord>;
  auditLog: AuditLogEntry[];
  activeJob?: ActiveScanJob | null;
  metrics: {
    activeDriftAlerts: number;
    publishedHeals: number;
    meanFaithfulnessScore: number;
    incidentsAnalyzed: number;
    estimatedHoursSaved: number;
    verifiedRecurrenceReductionPct?: number | null;
    verifiedCapaCount?: number;
  };
  dataSource: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX';
}

export interface IssueDriftContext {
  incident: IncidentTicket | null;
  matchedSop: { pageId: string; title: string; version: number } | null;
  matchConfidence: number;
  existingProposal: SopProposal | null;
  relatedIncidentCount: number;
}
