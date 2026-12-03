export type SeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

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

export interface SopSection {
  id: string;
  heading: string;
  level: number;
  html: string;
  plainText: string;
}

export interface SopDocument {
  pageId: string;
  spaceId?: string;
  spaceKey: string;
  title: string;
  version: number;
  webUrl?: string;
  equipmentTags: string[];
  sections: SopSection[];
  rawStorageHtml: string;
  updatedAt: string;
}

export interface IncidentCluster {
  clusterId: string;
  title: string;
  equipmentId: string;
  component: string;
  rootCauseSummary: string;
  frequency: number;
  severity: SeverityLevel;
  incidentKeys: string[];
  incidents: IncidentTicket[];
  matchedSopPageId: string;
  matchedSopTitle: string;
  matchConfidence: number;
  detectedAt: string;
}

export type DriftType =
  | 'OUTDATED_THRESHOLD'
  | 'MISSING_STEP'
  | 'OBSOLETE_PROCEDURE'
  | 'SAFETY_WARNING'
  | 'PART_REPLACEMENT';

export interface DriftItem {
  id: string;
  driftType: DriftType;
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

export type ClaimVerdict =
  | 'SUPPORTED'
  | 'PARTIALLY_SUPPORTED'
  | 'UNSUPPORTED'
  | 'CONTRADICTED';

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

export type EvalGateStatus = 'PASS' | 'WARN' | 'BLOCK';

export interface FaithfulnessReport {
  proposalId: string;
  evaluatedAt: string;
  modelUsed: string;
  judgeUnavailable: boolean;
  judgeErrorReason?: string;
  totalClaims: number;
  supportedClaims: number;
  partiallySupportedClaims: number;
  unsupportedClaims: number;
  contradictedClaims: number;
  faithfulnessScore: number; // 0-100
  citationCoverage: number; // 0-100
  gateStatus: EvalGateStatus;
  gateThreshold: number;
  singleSourceCount?: number;
  singleSourceSpecs?: string[];
  corroborationWarnings?: string[];
  hallucinationFlags: string[];
  claims: EvalClaim[];
}

export type ProposalStatus =
  | 'PENDING_REVIEW'
  | 'AWAITING_CAPA_SIGN_OFF'
  | 'PUBLISHED'
  | 'REJECTED';

export type ComplianceFramework =
  | 'ISO_9001_IATF_16949'
  | 'ISO_13485_FDA_CAPA'
  | 'GENERAL_OPS';

export interface CapaSignOff {
  capaId: string;
  framework: ComplianceFramework;
  approverName: string;
  approverAccountId: string;
  approverRole: string;
  verificationAttestation: boolean;
  signedAt: string;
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
  approvalRequestedAt?: string;
  approvalRequestedBy?: string;
  publishedAt?: string;
  publishedBy?: string;
  capaSignOff?: CapaSignOff;
  jsmBacklinksPosted?: number;
  rejectionReason?: string;
  executiveSummary: string;
  driftItems: DriftItem[];
  sectionDiffs: SectionDiff[];
  proposedStorageHtml: string;
  sourceIncidents: IncidentTicket[];
  faithfulness: FaithfulnessReport;
  llmEngine: string;
}

export interface ScanRunRecord {
  runId: string;
  triggeredBy:
    | 'SCHEDULED'
    | 'MANUAL_UI'
    | 'ROVO_AGENT'
    | 'MCP_TOOL'
    | 'JSM_PANEL'
    | 'ISSUE_RESOLVED_TRIGGER';
  startedAt: string;
  completedAt?: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  incidentsScanned: number;
  clustersFound: number;
  proposalsCreated: number;
  errorMessage?: string;
}

export interface AuditLogEntry {
  auditId: string;
  timestamp: string;
  action:
    | 'SCAN_COMPLETED'
    | 'DRAFT_CREATED'
    | 'EVAL_COMPLETED'
    | 'APPROVAL_REQUESTED'
    | 'SOP_PUBLISHED'
    | 'DRAFT_REJECTED'
    | 'CONFIG_UPDATED'
    | 'DRIFT_ALERT_POSTED';
  actor: string;
  actorAccountId?: string;
  proposalId?: string;
  sopPageId?: string;
  sopTitle?: string;
  details: string;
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
  recurrenceDeltaPct: number | null; // negative = reduction, e.g. -67 => "Recurrence ↓ 67%"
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

export interface DashboardSnapshot {
  config: AppConfig;
  proposals: SopProposal[];
  clusters: IncidentCluster[];
  sops: SopDocument[];
  effectivenessBySopPageId?: Record<string, SopEffectivenessRecord>;
  recentRuns: ScanRunRecord[];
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
