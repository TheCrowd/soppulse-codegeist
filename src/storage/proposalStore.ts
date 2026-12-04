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
  PROPOSAL_INDEX: 'soppulse:proposal-index',
  PROPOSAL_PREFIX: 'soppulse:proposal:',
  CLUSTERS: 'soppulse:clusters',
  RUNS: 'soppulse:runs',
  AUDIT: 'soppulse:audit',
  ACTIVE_JOB: 'soppulse:active-job',
  RUNTIME_ENV_ID: 'soppulse:runtime-env-id',
} as const;

export const MIN_FAITHFULNESS_THRESHOLD = 70;
export const MAX_FAITHFULNESS_THRESHOLD = 100;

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

export function getProposalKvsKey(proposalId: string): string {
  return `${KEYS.PROPOSAL_PREFIX}${proposalId}`;
}

export function validateConfigUpdate(partial: Partial<AppConfig>): Partial<AppConfig> {
  const sanitized: Partial<AppConfig> = { ...partial };

  if (sanitized.faithfulnessThreshold !== undefined) {
    const val = Number(sanitized.faithfulnessThreshold);
    if (!Number.isFinite(val) || val < MIN_FAITHFULNESS_THRESHOLD || val > MAX_FAITHFULNESS_THRESHOLD) {
      throw new Error(
        `Invalid faithfulnessThreshold (${sanitized.faithfulnessThreshold}): must be between ${MIN_FAITHFULNESS_THRESHOLD} and ${MAX_FAITHFULNESS_THRESHOLD}.`
      );
    }
    sanitized.faithfulnessThreshold = Math.round(val);
  }

  if (sanitized.lookbackDays !== undefined) {
    const days = Number(sanitized.lookbackDays);
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      throw new Error(`Invalid lookbackDays (${sanitized.lookbackDays}): must be between 1 and 365.`);
    }
    sanitized.lookbackDays = Math.round(days);
  }

  if (sanitized.minClusterSize !== undefined) {
    const minSize = Number(sanitized.minClusterSize);
    if (!Number.isFinite(minSize) || minSize < 1 || minSize > 20) {
      throw new Error(`Invalid minClusterSize (${sanitized.minClusterSize}): must be between 1 and 20.`);
    }
    sanitized.minClusterSize = Math.round(minSize);
  }

  return sanitized;
}

export async function getConfig(): Promise<AppConfig> {
  const stored = await kvsGet<Partial<AppConfig>>(KEYS.CONFIG);
  return { ...DEFAULT_APP_CONFIG, ...(stored ?? {}) };
}

export async function saveConfig(partial: Partial<AppConfig>): Promise<AppConfig> {
  const validated = validateConfigUpdate(partial);
  const merged = { ...(await getConfig()), ...validated };
  await kvsSet(KEYS.CONFIG, merged);
  return merged;
}

async function getProposalIndex(): Promise<string[]> {
  return (await kvsGet<string[]>(KEYS.PROPOSAL_INDEX)) ?? [];
}

async function saveProposalIndex(ids: string[]): Promise<void> {
  const deduped = Array.from(new Set(ids)).slice(0, 50);
  await kvsSet(KEYS.PROPOSAL_INDEX, deduped);
}

/**
 * Per-proposal KVS storage (eliminates 240KB single-key overflow and parallel worker clobbering):
 * - Index stored under `soppulse:proposal-index` (string[])
 * - Each proposal stored independently under `soppulse:proposal:<proposalId>`
 */
export async function getProposals(): Promise<SopProposal[]> {
  const ids = await getProposalIndex();
  if (ids.length === 0) return [];

  const fetched = await Promise.all(
    ids.map((id) => kvsGet<SopProposal>(getProposalKvsKey(id)))
  );
  return fetched.filter((p): p is SopProposal => Boolean(p));
}

export async function getProposalById(proposalId: string): Promise<SopProposal | undefined> {
  return await kvsGet<SopProposal>(getProposalKvsKey(proposalId));
}

export async function upsertProposal(proposal: SopProposal): Promise<SopProposal[]> {
  // Write the individual proposal under its own isolated key first
  await kvsSet(getProposalKvsKey(proposal.proposalId), proposal);

  // Update lightweight ID index without overwriting sibling proposal bodies
  const existingIds = await getProposalIndex();
  const nextIds = [proposal.proposalId, ...existingIds.filter((id) => id !== proposal.proposalId)];
  await saveProposalIndex(nextIds);

  return await getProposals();
}

export async function saveProposals(proposals: SopProposal[]): Promise<void> {
  const limited = proposals.slice(0, 50);
  await Promise.all(limited.map((p) => kvsSet(getProposalKvsKey(p.proposalId), p)));
  await saveProposalIndex(limited.map((p) => p.proposalId));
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

export async function saveRuntimeEnvId(envId: string): Promise<void> {
  const cleaned = envId.trim();
  if (cleaned) {
    await kvsSet(KEYS.RUNTIME_ENV_ID, cleaned);
  }
}

export async function getRuntimeEnvId(): Promise<string | null> {
  return (await kvsGet<string>(KEYS.RUNTIME_ENV_ID)) ?? null;
}
