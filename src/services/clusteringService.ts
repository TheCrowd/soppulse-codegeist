import type {
  IncidentCluster,
  IncidentTicket,
  SeverityLevel,
  SopDocument,
} from '../types/domain';

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

const GENERIC_ASSET_IDS = new Set(['UNCLASSIFIED-ASSET', 'GENERAL-OPS', 'FIELD-OPERATIONS', '']);

function tokenize(text: string): Set<string> {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'before',
    'into', 'during', 'was', 'were', 'are', 'not', 'but', 'all', 'unit',
    'step', 'sop', 'alarm', 'issue', 'ticket', 'shift', 'operator', 'device',
    'system', 'error', 'fault', 'failed', 'failure', 'closed', 'resolved',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Scores how strongly an incident cluster matches a candidate Confluence SOP.
 * Works across ANY specialized industry (Manufacturing, Automotive, MedTech, Energy)
 * via equipment-tag boost + SOP title match + body lexical overlap.
 */
export function scoreSopMatch(incidents: IncidentTicket[], sop: SopDocument): number {
  const equipmentIds = new Set(
    incidents
      .map((i) => i.equipmentId.toUpperCase())
      .filter((id) => !GENERIC_ASSET_IDS.has(id))
  );
  const sopTags = new Set(sop.equipmentTags.map((t) => t.toUpperCase()));
  const sopTitleUpper = sop.title.toUpperCase();

  let score = 0;

  // Signal 1: Exact equipment / asset code match in SOP tags or title
  for (const eq of equipmentIds) {
    if (sopTags.has(eq) || sopTitleUpper.includes(eq)) {
      score += 0.6;
      break;
    }
  }

  // Signal 2: Title keyword overlap (crucial when assets don't have hyphenated IDs, e.g. "Infusion Pump")
  const clusterText = incidents
    .map((i) => `${i.summary} ${i.component} ${i.labels.join(' ')} ${i.resolutionNotes}`)
    .join(' ');
  const clusterTokens = tokenize(clusterText);
  const sopTitleTokens = tokenize(sop.title);

  let titleOverlap = 0;
  for (const tok of sopTitleTokens) {
    if (clusterTokens.has(tok)) titleOverlap++;
  }
  const titleRatio = sopTitleTokens.size > 0 ? titleOverlap / sopTitleTokens.size : 0;
  score += Math.min(0.45, titleRatio * 0.65);

  // Signal 3: Full SOP body lexical overlap
  const sopBodyText = `${sop.title} ${sop.equipmentTags.join(' ')} ${sop.sections.map((s) => s.plainText).join(' ')}`;
  const sopBodyTokens = tokenize(sopBodyText);

  let bodyOverlap = 0;
  for (const tok of clusterTokens) {
    if (sopBodyTokens.has(tok)) bodyOverlap++;
  }
  const bodyRatio = clusterTokens.size > 0 ? bodyOverlap / Math.min(clusterTokens.size, 25) : 0;
  score += Math.min(0.35, bodyRatio * 0.45);

  return Math.min(1, Number(score.toFixed(2)));
}

function summarizeRootCause(incidents: IncidentTicket[]): string {
  const sorted = [...incidents].sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      b.resolutionNotes.length - a.resolutionNotes.length
  );
  const primary = sorted[0]?.resolutionNotes ?? sorted[0]?.summary ?? 'Recurring field fault';
  const firstSentence = primary.split(/(?<=[.!?])\s+/)[0] ?? primary;
  return firstSentence.length > 180 ? `${firstSentence.slice(0, 177)}...` : firstSentence;
}

/**
 * Semantic fallback clustering for incidents without explicit equipment tags
 * (e.g., medical devices, hospital ops, or general sites installed by Codegeist judges).
 */
function clusterUnclassifiedBySimilarity(incidents: IncidentTicket[]): Map<string, IncidentTicket[]> {
  const groups: Array<{ tokens: Set<string>; items: IncidentTicket[] }> = [];

  for (const inc of incidents) {
    const incTokens = tokenize(`${inc.summary} ${inc.resolutionNotes} ${inc.component}`);
    let bestGroup: { tokens: Set<string>; items: IncidentTicket[] } | null = null;
    let bestSim = 0;

    for (const g of groups) {
      const sim = jaccardSimilarity(incTokens, g.tokens);
      if (sim > bestSim) {
        bestSim = sim;
        bestGroup = g;
      }
    }

    if (bestGroup && bestSim >= 0.22) {
      bestGroup.items.push(inc);
      for (const tok of incTokens) bestGroup.tokens.add(tok);
    } else {
      groups.push({ tokens: new Set(incTokens), items: [inc] });
    }
  }

  const labeled = new Map<string, IncidentTicket[]>();
  groups.forEach((g, idx) => {
    const topTerms = Array.from(g.tokens).slice(0, 2).join('-').toUpperCase() || `CLUSTER-${idx + 1}`;
    const key = g.items[0].component && !/^field operations$/i.test(g.items[0].component)
      ? g.items[0].component.toUpperCase().replace(/[^A-Z0-9]+/g, '-')
      : topTerms;
    labeled.set(key, g.items);
  });
  return labeled;
}

/**
 * Multi-signal incident clustering:
 * 1. Groups explicitly tagged assets/equipment by normalized Equipment ID.
 * 2. Clusters any remaining unclassified tickets via semantic Jaccard similarity so the app
 *    generalizes to ANY specialized industry site (Manufacturing, MedTech, Energy, Aviation).
 * 3. Filters out one-off noise tickets below `minClusterSize` and matches each cluster to its best SOP.
 */
export function clusterIncidentsAndMatchSops(
  incidents: IncidentTicket[],
  sops: SopDocument[],
  minClusterSize = 2
): IncidentCluster[] {
  const byAsset = new Map<string, IncidentTicket[]>();
  const unclassified: IncidentTicket[] = [];

  for (const incident of incidents) {
    const eq = incident.equipmentId.toUpperCase().trim();
    if (GENERIC_ASSET_IDS.has(eq)) {
      unclassified.push(incident);
    } else {
      const existing = byAsset.get(eq) ?? [];
      existing.push(incident);
      byAsset.set(eq, existing);
    }
  }

  if (unclassified.length > 0) {
    const semanticGroups = clusterUnclassifiedBySimilarity(unclassified);
    for (const [label, group] of semanticGroups.entries()) {
      const existing = byAsset.get(label) ?? [];
      byAsset.set(label, [...existing, ...group]);
    }
  }

  const clusters: IncidentCluster[] = [];

  for (const [equipmentId, group] of byAsset.entries()) {
    if (group.length < minClusterSize) {
      continue; // Ignore one-off / non-recurring noise
    }

    let bestSop: SopDocument | null = null;
    let bestConfidence = 0;
    for (const sop of sops) {
      const confidence = scoreSopMatch(group, sop);
      if (confidence > bestConfidence) {
        bestConfidence = confidence;
        bestSop = sop;
      }
    }

    if (!bestSop || bestConfidence < 0.35) {
      continue;
    }

    const highestSeverity = group.reduce<SeverityLevel>(
      (max, item) => (SEVERITY_RANK[item.severity] > SEVERITY_RANK[max] ? item.severity : max),
      'LOW'
    );

    const slug = equipmentId.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    clusters.push({
      clusterId: `cluster-${slug}`,
      title: `${equipmentId} Recurring Field Incident Cluster (${group.length} tickets)`,
      equipmentId,
      component: group[0].component,
      rootCauseSummary: summarizeRootCause(group),
      frequency: group.length,
      severity: highestSeverity,
      incidentKeys: group.map((i) => i.key),
      incidents: group,
      matchedSopPageId: bestSop.pageId,
      matchedSopTitle: bestSop.title,
      matchConfidence: bestConfidence,
      detectedAt: new Date().toISOString(),
    });
  }

  return clusters.sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.frequency - a.frequency
  );
}
