import type { CapaSignOff, IncidentComment, IncidentTicket, SeverityLevel } from '../types/domain';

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

  if (component && !/^field operations|general|support|other$/i.test(component.trim())) {
    return component.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  }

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
    assignee?: { accountId?: string; displayName?: string };
    reporter?: { accountId?: string; displayName?: string };
    resolutiondate?: string;
    updated?: string;
    comment?: {
      comments?: Array<{
        author?: { accountId?: string; displayName?: string; accountType?: string };
        body?: unknown;
        jsdPublic?: boolean;
        public?: boolean;
        createdAt?: string;
        created?: string;
      }>;
    };
  };
}

/**
 * Classifies whether a JSM comment comes from a trusted resolver/internal agent vs. an untrusted
 * customer/reporter (Opus Tier-1 #1: customer/reporter text is reference-only and cannot ground SOP specs).
 */
export function isTrustedComment(comment: IncidentComment): boolean {
  if (comment.authorRole === 'REPORTER' || comment.authorRole === 'CUSTOMER') {
    return false;
  }
  return true;
}

function normalizeJiraIssue(issue: RawJiraIssue): IncidentTicket {
  const summary = issue.fields.summary ?? '';
  const description = extractAdfText(issue.fields.description);
  const rawComments = issue.fields.comment?.comments ?? [];
  const assigneeId = issue.fields.assignee?.accountId;
  const assigneeName = issue.fields.assignee?.displayName ?? 'Unassigned';
  const reporterId = issue.fields.reporter?.accountId;
  const reporterName = issue.fields.reporter?.displayName;

  const comments: IncidentComment[] = rawComments.map((c) => {
    const authorName = c.author?.displayName ?? 'Field Engineer';
    const authorId = c.author?.accountId;
    const isAssignee = Boolean(
      (assigneeId && authorId && assigneeId === authorId) ||
        (assigneeName !== 'Unassigned' && authorName === assigneeName)
    );
    const isReporter = Boolean(
      !isAssignee &&
        ((reporterId && authorId && reporterId === authorId) ||
          (reporterName && authorName === reporterName))
    );
    const isCustomerAccount = c.author?.accountType === 'customer';
    const isPublicJsd = c.jsdPublic === true || c.public === true;
    const isInternal = c.jsdPublic === false || c.public === false || isAssignee;

    let authorRole: IncidentComment['authorRole'] = 'AGENT';
    if (isAssignee) {
      authorRole = 'ASSIGNEE';
    } else if (isCustomerAccount) {
      authorRole = 'CUSTOMER';
    } else if (isReporter && isPublicJsd) {
      authorRole = 'REPORTER';
    } else if (isReporter) {
      authorRole = 'REPORTER';
    }

    return {
      author: authorName,
      body: extractAdfText(c.body),
      createdAt: c.created ?? c.createdAt ?? new Date().toISOString(),
      isInternal,
      authorRole,
    };
  });

  // Trusted-Author Rule: resolutionNotes must ONLY pull from technician/internal comments, NEVER customer/reporter comments
  const trustedComments = comments.filter(isTrustedComment);

  const resolutionComment = [...trustedComments]
    .reverse()
    .find((c) =>
      /resolution|root cause|fixed|replaced|verified|reintegrate|torqued|flow/i.test(c.body)
    );

  const resolutionNotes =
    resolutionComment?.body ||
    trustedComments[trustedComments.length - 1]?.body ||
    description;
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
    assignee: assigneeName,
    reporter: reporterName,
    webUrl: `/browse/${issue.key}`,
  };
}

async function getSeedIncidents(): Promise<IncidentTicket[]> {
  const { SEED_INCIDENTS } = await import('../../scripts/seed-dataset');
  return SEED_INCIDENTS;
}

/**
 * Fetches closed JSM incident tickets using /rest/api/3/search/jql with nextPageToken pagination
 * (up to maxResultsTotal, default 200).
 * Per P0-6: Throws directly on errors unless demoModeFallback is explicitly enabled (true).
 */
export async function fetchClosedJsmIncidents(params: {
  projectKey: string;
  lookbackDays: number;
  demoModeFallback?: boolean;
  maxResultsTotal?: number;
}): Promise<{ incidents: IncidentTicket[]; source: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX' }> {
  const allowDemo = params.demoModeFallback === true;
  const maxResultsTotal = params.maxResultsTotal ?? 200;

  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const jql = `project = "${params.projectKey}" AND statusCategory = Done AND updated >= -${params.lookbackDays}d ORDER BY updated DESC`;
    const collected: RawJiraIssue[] = [];
    let nextPageToken: string | undefined;
    let pagesFetched = 0;

    while (collected.length < maxResultsTotal && pagesFetched < 6) {
      pagesFetched++;
      const bodyPayload: Record<string, unknown> = {
        jql,
        maxResults: Math.min(50, maxResultsTotal - collected.length),
        fields: [
          'summary',
          'description',
          'status',
          'priority',
          'labels',
          'components',
          'assignee',
          'reporter',
          'resolutiondate',
          'updated',
          'comment',
        ],
      };
      if (nextPageToken) {
        bodyPayload.nextPageToken = nextPageToken;
      }

      const response = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (!response.ok) {
        throw new Error(`Jira JQL search failed: ${response.status}`);
      }

      const data = (await response.json()) as {
        issues?: RawJiraIssue[];
        nextPageToken?: string;
        isLast?: boolean;
      };
      collected.push(...(data.issues ?? []));
      if (data.isLast || !data.nextPageToken) break;
      nextPageToken = data.nextPageToken;
    }

    const incidents = collected.map(normalizeJiraIssue);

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
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,labels,components,assignee,reporter,resolutiondate,updated,comment`,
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

/**
 * P1-7: Resolves the authenticated Atlassian user's identity via `api.asUser()` so CAPA sign-off
 * records the verified Atlassian accountId and displayName rather than trusting spoofable free text.
 */
export async function getAuthenticatedAtlassianUser(): Promise<{
  accountId: string;
  displayName: string;
} | null> {
  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const res = await api.asUser().requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accountId?: string; displayName?: string };
    if (data.accountId && data.displayName) {
      return { accountId: data.accountId, displayName: data.displayName };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * RBAC check for `updateConfig`: verifies the calling user has Jira/Project Administrator
 * permission via `api.asUser().requestJira('/rest/api/3/mypermissions')`. Fails closed.
 */
export async function verifyUserCanAdministerConfig(
  projectKey?: string
): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const reqRoute = projectKey
      ? route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER,ADMINISTER_PROJECTS`
      : route`/rest/api/3/mypermissions?permissions=ADMINISTER,ADMINISTER_PROJECTS`;

    const res = await api.asUser().requestJira(reqRoute, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { allowed: false, reason: `Permission check failed with HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      permissions?: {
        ADMINISTER?: { havePermission?: boolean };
        ADMINISTER_PROJECTS?: { havePermission?: boolean };
      };
    };
    const isAdmin = Boolean(
      data.permissions?.ADMINISTER?.havePermission ||
        data.permissions?.ADMINISTER_PROJECTS?.havePermission
    );
    return isAdmin
      ? { allowed: true }
      : { allowed: false, reason: 'Requires Jira Administrator or Project Administrator permission' };
  } catch (err) {
    return {
      allowed: false,
      reason: `Unable to verify administrator permission (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

export interface JsmCommentClient {
  addComment: (issueKey: string, commentText: string) => Promise<void>;
}

/**
 * Bidirectional CAPA Traceability (JSM Reverse Write-Back, requires `write:jira-work`):
 * Posts a structured audit comment onto each source JSM incident ticket once a controlled
 * CAPA SOP update is published to Confluence (bounded concurrency = 3).
 */
export async function postCapaClosureCommentsToJsm(params: {
  incidentKeys: string[];
  capaSignOff: CapaSignOff;
  sopTitle: string;
  sopNewVersion: number;
  sopWebUrl?: string;
  faithfulnessScore: number;
  demoModeFallback?: boolean;
  useAsUser?: boolean;
  client?: JsmCommentClient;
}): Promise<{ postedCount: number; failedKeys: string[] }> {
  const uniqueKeys = Array.from(new Set(params.incidentKeys));
  if (uniqueKeys.length === 0) return { postedCount: 0, failedKeys: [] };

  const commentText =
    `[SOPPulse Controlled CAPA Update] This incident drove a verified SOP revision:\n` +
    `• SOP: ${params.sopTitle} (published v${params.sopNewVersion})${params.sopWebUrl ? ` — ${params.sopWebUrl}` : ''}\n` +
    `• CAPA ID: ${params.capaSignOff.capaId} (${params.capaSignOff.framework})\n` +
    `• Faithfulness Eval: ${params.faithfulnessScore}% Grounded\n` +
    `• Signed by: ${params.capaSignOff.approverName} (${params.capaSignOff.approverRole}) [accountId: ${params.capaSignOff.approverAccountId}]\n` +
    `• Timestamp: ${params.capaSignOff.signedAt}`;

  // Skip real HTTP posts for synthetic demo keys when explicitly in demo mode and no mock client is supplied
  if (params.demoModeFallback === true && !params.client && uniqueKeys.every((k) => k.startsWith('OPS-'))) {
    return { postedCount: uniqueKeys.length, failedKeys: [] };
  }

  let postedCount = 0;
  const failedKeys: string[] = [];
  const concurrency = 3;
  let cursor = 0;

  const postOne = async (issueKey: string) => {
    try {
      if (params.client) {
        await params.client.addComment(issueKey, commentText);
        postedCount++;
        return;
      }

      const forgeApi = await import('@forge/api');
      const api = forgeApi.default;
      const { route } = forgeApi;
      const caller = params.useAsUser !== false ? api.asUser() : api.asApp();

      const res = await caller.requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          body: {
            type: 'doc',
            version: 1,
            content: commentText.split('\n').map((line) => ({
              type: 'paragraph',
              content: [{ type: 'text', text: line }],
            })),
          },
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      postedCount++;
    } catch (err) {
      console.warn(
        `[SOPPulse JSM Backlink] Failed posting CAPA comment to ${issueKey}:`,
        err instanceof Error ? err.message : String(err)
      );
      failedKeys.push(issueKey);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, uniqueKeys.length) }, async () => {
    while (cursor < uniqueKeys.length) {
      const idx = cursor++;
      await postOne(uniqueKeys[idx]);
    }
  });
  await Promise.all(workers);

  return { postedCount, failedKeys };
}

/**
 * Event-Driven Drift Alert (Opus Tier-1 #3):
 * When a JSM ticket transitions to Resolved/Done and diverges from its matched Confluence SOP,
 * posts a single idempotent internal alert comment linking straight to SOPPulse Command Center.
 */
export async function postDriftAlertCommentToJsm(params: {
  issueKey: string;
  sopTitle: string;
  sopVersion: number;
  divergentSpecs: string[];
  commandCenterUrl: string;
  proposalId?: string;
  client?: JsmCommentClient;
}): Promise<boolean> {
  const marker = '[SOPPulse Auto-Drift Check]';
  const specsLine =
    params.divergentSpecs.length > 0
      ? `• Divergent parameters / parts detected: ${params.divergentSpecs.slice(0, 8).join(', ')}\n`
      : '';
  const commentText =
    `${marker} This ticket's resolution appears to diverge from ${params.sopTitle} (v${params.sopVersion}):\n` +
    specsLine +
    `${params.proposalId ? `• Linked Draft Proposal: ${params.proposalId}\n` : ''}` +
    `• Action: Review evidence-cited diff & faithfulness audit in SOPPulse Command Center -> ${params.commandCenterUrl}`;

  if (params.client) {
    await params.client.addComment(params.issueKey, commentText);
    return true;
  }

  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route } = forgeApi;

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${params.issueKey}/comment`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: {
          type: 'doc',
          version: 1,
          content: commentText.split('\n').map((line) => ({
            type: 'paragraph',
            content: [{ type: 'text', text: line }],
          })),
        },
        properties: [{ key: 'sd.public.comment', value: { internal: true } }],
      }),
    });

    if (!res.ok) {
      console.warn(`[SOPPulse Auto-Drift] Failed posting comment to ${params.issueKey}: HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(
      `[SOPPulse Auto-Drift] Error posting drift alert to ${params.issueKey}:`,
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}
