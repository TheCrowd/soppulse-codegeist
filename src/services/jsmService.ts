import type { IncidentComment, IncidentTicket, SeverityLevel } from '../types/domain';

/**
 * Recursively extracts plain text from Jira Atlassian Document Format (ADF) JSON or raw string.
 */
export function extractAdfText(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractAdfText).filter(Boolean).join(' ');
  }
  if (typeof node === 'object') {
    const record = node as { text?: string; content?: unknown[]; type?: string };
    if (typeof record.text === 'string') {
      return record.text;
    }
    if (Array.isArray(record.content)) {
      const sep = record.type === 'doc' || record.type === 'paragraph' ? '\n' : ' ';
      return record.content.map(extractAdfText).filter(Boolean).join(sep).trim();
    }
  }
  return '';
}

const JIRA_ISSUE_KEY_PREFIXES = new Set([
  'SOP', 'OPS', 'INC', 'JSM', 'JIRA', 'DEMO', 'HELP', 'SUP', 'TICKET', 'CAPA', 'E', 'F',
]);

function inferEquipmentId(
  summary: string,
  description: string,
  labels: string[],
  component?: string
): string {
  const combined = `${summary} ${description} ${labels.join(' ')}`;

  // 1. Explicit asset / equipment tag (works across Manufacturing, Automotive, MedTech, Energy)
  const assetMatches = combined.match(/\b[A-Z]{2,8}-[A-Z0-9]{1,8}(?:-[A-Z0-9]{1,8})*\b/g) ?? [];
  for (const candidate of assetMatches) {
    const prefix = candidate.split('-')[0].toUpperCase();
    if (JIRA_ISSUE_KEY_PREFIXES.has(prefix) && /^[A-Z]+-\d+$/.test(candidate)) {
      continue;
    }
    if (/\d/.test(candidate)) {
      return candidate.toUpperCase();
    }
  }

  // 2. Non-generic Jira Component
  if (component && !/^field operations|general|support|other$/i.test(component.trim())) {
    return component.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  }

  // 3. Technical label fallback
  const technicalLabel = labels.find(
    (l) => l.length >= 3 && !/^(sop-drift|bug|incident|urgent|p\d)$/i.test(l)
  );
  if (technicalLabel) {
    return technicalLabel.toUpperCase();
  }

  return 'UNCLASSIFIED-ASSET';
}

function mapPriorityToSeverity(priorityName?: string): SeverityLevel {
  const p = (priorityName ?? '').toLowerCase();
  if (p.includes('highest') || p.includes('critical') || p.includes('p1')) return 'CRITICAL';
  if (p.includes('high') || p.includes('p2')) return 'HIGH';
  if (p.includes('medium') || p.includes('p3')) return 'MEDIUM';
  return 'LOW';
}

interface RawJiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    status?: { name?: string };
    priority?: { name?: string };
    labels?: string[];
    components?: Array<{ name: string }>;
    assignee?: { displayName?: string };
    resolutiondate?: string;
    updated?: string;
    comment?: {
      comments?: Array<{
        author?: { displayName?: string };
        body?: unknown;
        created?: string;
      }>;
    };
  };
}

function normalizeJiraIssue(issue: RawJiraIssue): IncidentTicket {
  const summary = issue.fields.summary ?? '';
  const description = extractAdfText(issue.fields.description);
  const rawComments = issue.fields.comment?.comments ?? [];
  const comments: IncidentComment[] = rawComments.map((c) => ({
    author: c.author?.displayName ?? 'Field Engineer',
    body: extractAdfText(c.body),
    createdAt: c.created ?? new Date().toISOString(),
  }));

  const resolutionComment = [...comments]
    .reverse()
    .find((c) =>
      /resolution|root cause|fixed|replaced|verified|reintegrate|torqued|flow/i.test(c.body)
    );

  const resolutionNotes =
    resolutionComment?.body || comments[comments.length - 1]?.body || description;
  const labels = issue.fields.labels ?? [];
  const componentName = issue.fields.components?.[0]?.name ?? 'Field Operations';

  return {
    id: issue.id,
    key: issue.key,
    summary,
    description,
    resolutionNotes,
    comments,
    equipmentId: inferEquipmentId(summary, description, labels, componentName),
    component: componentName,
    labels,
    severity: mapPriorityToSeverity(issue.fields.priority?.name),
    status: issue.fields.status?.name ?? 'Closed',
    closedAt: issue.fields.resolutiondate ?? issue.fields.updated ?? new Date().toISOString(),
    assignee: issue.fields.assignee?.displayName ?? 'Unassigned',
    webUrl: `/browse/${issue.key}`,
  };
}

async function getSeedIncidents(): Promise<IncidentTicket[]> {
  const { SEED_INCIDENTS } = await import('../../scripts/seed-dataset');
  return SEED_INCIDENTS;
}

/**
 * Fetches closed JSM incident tickets using the modern Jira Cloud /rest/api/3/search/jql API.
 * Per P0-6: Throws directly on errors unless demoModeFallback is explicitly enabled (true).
 */
export async function fetchClosedJsmIncidents(params: {
  projectKey: string;
  lookbackDays: number;
  demoModeFallback?: boolean;
}): Promise<{ incidents: IncidentTicket[]; source: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX' }> {
  const allowDemo = params.demoModeFallback === true;

  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const jql = `project = "${params.projectKey}" AND statusCategory = Done AND updated >= -${params.lookbackDays}d ORDER BY updated DESC`;

    const response = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        maxResults: 50,
        fields: [
          'summary',
          'description',
          'status',
          'priority',
          'labels',
          'components',
          'assignee',
          'resolutiondate',
          'updated',
          'comment',
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Jira JQL search failed: ${response.status}`);
    }

    const data = (await response.json()) as { issues?: RawJiraIssue[] };
    const incidents = (data.issues ?? []).map(normalizeJiraIssue);

    if (incidents.length > 0) {
      return { incidents, source: 'LIVE_ATLASSIAN' };
    }
    if (allowDemo) {
      return { incidents: await getSeedIncidents(), source: 'DEMO_SANDBOX' };
    }
    return { incidents: [], source: 'LIVE_ATLASSIAN' };
  } catch (err) {
    if (allowDemo) {
      return { incidents: await getSeedIncidents(), source: 'DEMO_SANDBOX' };
    }
    throw err;
  }
}

/**
 * Fetches a single JSM incident by key (used by the JSM Issue Panel & Rovo single-ticket actions).
 * Per P0-6: Throws directly on errors unless demoModeFallback is explicitly enabled (true).
 */
export async function fetchIncidentByKey(
  issueKey: string,
  options: { demoModeFallback?: boolean } = {}
): Promise<IncidentTicket | null> {
  const allowDemo = options.demoModeFallback === true;

  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const response = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,labels,components,assignee,resolutiondate,updated,comment`,
        { headers: { Accept: 'application/json' } }
      );

    if (!response.ok) {
      throw new Error(`Jira issue lookup failed: ${response.status}`);
    }

    const issue = (await response.json()) as RawJiraIssue;
    return normalizeJiraIssue(issue);
  } catch (err) {
    if (allowDemo) {
      const seed = await getSeedIncidents();
      return seed.find((i) => i.key.toUpperCase() === issueKey.toUpperCase()) ?? seed[0] ?? null;
    }
    throw err;
  }
}
