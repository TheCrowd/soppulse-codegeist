import type {
  ActiveScanJob,
  AppConfig,
  AuditLogEntry,
  IncidentCluster,
  ScanRunRecord,
  SopProposal,
} from '../types/domain';

const KEYS = {
  CONFIG: 'soppulse:config',
  PROPOSALS: 'soppulse:proposals',
  CLUSTERS: 'soppulse:clusters',
  RUNS: 'soppulse:runs',
  AUDIT: 'soppulse:audit',
  ACTIVE_JOB: 'soppulse:active-job',
} as const;

export const DEFAULT_APP_CONFIG: AppConfig = {
  jsmProjectKey: 'SOP',
  confluenceSpaceKey: 'SOP',
  lookbackDays: 30,
  minClusterSize: 2,
  faithfulnessThreshold: 85,
  demoModeFallback: false,
};

// In-memory mirror used automatically during local tests / non-Forge runtime
const memoryStore = new Map<string, unknown>();

async function kvsGet<T>(key: string): Promise<T | undefined> {
  try {
    const mod = await import('@forge/kvs');
    if (mod?.kvs?.get) {
      const val = (await mod.kvs.get(key)) as T | undefined;
      return val;
    }
  } catch {
    // Fall through to in-memory store
  }
  return memoryStore.get(key) as T | undefined;
}

async function kvsSet<T>(key: string, value: T): Promise<void> {
  memoryStore.set(key, value);
  try {
    const mod = await import('@forge/kvs');
    if (mod?.kvs?.set) {
      await mod.kvs.set(key, value);
    }
  } catch {
    // Local/test environment uses memoryStore
  }
}

export function clearMemoryStore(): void {
  memoryStore.clear();
}

export async function getConfig(): Promise<AppConfig> {
  const stored = await kvsGet<Partial<AppConfig>>(KEYS.CONFIG);
  return { ...DEFAULT_APP_CONFIG, ...(stored ?? {}) };
}

export async function saveConfig(partial: Partial<AppConfig>): Promise<AppConfig> {
  const merged = { ...(await getConfig()), ...partial };
  await kvsSet(KEYS.CONFIG, merged);
  return merged;
}

export async function getProposals(): Promise<SopProposal[]> {
  return (await kvsGet<SopProposal[]>(KEYS.PROPOSALS)) ?? [];
}

export async function getProposalById(proposalId: string): Promise<SopProposal | undefined> {
  const all = await getProposals();
  return all.find((p) => p.proposalId === proposalId);
}

export async function upsertProposal(proposal: SopProposal): Promise<SopProposal[]> {
  const all = await getProposals();
  const idx = all.findIndex(
    (p) => p.proposalId === proposal.proposalId || p.clusterId === proposal.clusterId
  );
  if (idx >= 0) {
    all[idx] = proposal;
  } else {
    all.unshift(proposal);
  }
  await kvsSet(KEYS.PROPOSALS, all.slice(0, 50));
  return all;
}

export async function saveProposals(proposals: SopProposal[]): Promise<void> {
  await kvsSet(KEYS.PROPOSALS, proposals.slice(0, 50));
}

export async function getClusters(): Promise<IncidentCluster[]> {
  return (await kvsGet<IncidentCluster[]>(KEYS.CLUSTERS)) ?? [];
}

export async function saveClusters(clusters: IncidentCluster[]): Promise<void> {
  await kvsSet(KEYS.CLUSTERS, clusters.slice(0, 50));
}

export async function getScanRuns(): Promise<ScanRunRecord[]> {
  return (await kvsGet<ScanRunRecord[]>(KEYS.RUNS)) ?? [];
}

export async function recordScanRun(run: ScanRunRecord): Promise<void> {
  const runs = await getScanRuns();
  const idx = runs.findIndex((r) => r.runId === run.runId);
  if (idx >= 0) {
    runs[idx] = run;
  } else {
    runs.unshift(run);
  }
  await kvsSet(KEYS.RUNS, runs.slice(0, 20));
}

export async function getAuditLog(): Promise<AuditLogEntry[]> {
  return (await kvsGet<AuditLogEntry[]>(KEYS.AUDIT)) ?? [];
}

export async function appendAuditEntry(
  entry: Omit<AuditLogEntry, 'auditId' | 'timestamp'>
): Promise<AuditLogEntry> {
  const full: AuditLogEntry = {
    ...entry,
    auditId: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  const log = await getAuditLog();
  log.unshift(full);
  await kvsSet(KEYS.AUDIT, log.slice(0, 100));
  return full;
}

export async function getActiveScanJob(): Promise<ActiveScanJob | null> {
  return (await kvsGet<ActiveScanJob | null>(KEYS.ACTIVE_JOB)) ?? null;
}

export async function saveActiveScanJob(job: ActiveScanJob | null): Promise<void> {
  await kvsSet(KEYS.ACTIVE_JOB, job);
}
