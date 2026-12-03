import type { SopDocument, SopSection } from '../types/domain';

export class SopVersionConflictError extends Error {
  public readonly code = 'SOP_VERSION_CONFLICT';
  public readonly pageId: string;
  public readonly expectedVersion: number;
  public readonly actualVersion: number;

  constructor(pageId: string, title: string, expectedVersion: number, actualVersion: number) {
    super(
      `SOP_VERSION_CONFLICT: Confluence page "${title}" (id=${pageId}) was concurrently updated to v${actualVersion} while this draft targeted v${expectedVersion}. Regenerate the revision draft before publishing to avoid overwriting concurrent edits.`
    );
    this.name = 'SopVersionConflictError';
    this.pageId = pageId;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

/**
 * Verifies optimistic concurrency before writing to Confluence (P1-8).
 */
export function assertNoSopVersionConflict(
  pageId: string,
  title: string,
  expectedVersion: number,
  latestVersion: number
): void {
  if (latestVersion !== expectedVersion) {
    throw new SopVersionConflictError(pageId, title, expectedVersion, latestVersion);
  }
}

/**
 * Strips Confluence Storage Format XHTML tags into readable newline-delimited plain text.
 */
export function storageHtmlToPlainText(html: string): string {
  return html
    .replace(/<\/(p|li|tr|div|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{2,}/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Block-aware Storage Format serializer:
 * Converts numbered steps ("Step 1:", "1.") into <ol><li>, bullet points ("- ", "* ") into <ul><li>,
 * and standard paragraphs into <p>, preserving structured document formatting.
 */
export function plainTextToStorageHtml(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks: string[] = [];
  let listMode: 'ol' | 'ul' | null = null;
  let listItems: string[] = [];

  const flushList = () => {
    if (!listMode || listItems.length === 0) return;
    blocks.push(
      `<${listMode}>\n${listItems.map((item) => `  <li><p>${escapeXml(item)}</p></li>`).join('\n')}\n</${listMode}>`
    );
    listMode = null;
    listItems = [];
  };

  for (const line of lines) {
    const orderedMatch = line.match(/^(?:step\s+\d+\s*[:.-]|\d+[.)])\s+(.+)$/i);
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);

    if (orderedMatch) {
      if (listMode !== 'ol') {
        flushList();
        listMode = 'ol';
      }
      listItems.push(orderedMatch[1]);
    } else if (bulletMatch) {
      if (listMode !== 'ul') {
        flushList();
        listMode = 'ul';
      }
      listItems.push(bulletMatch[1]);
    } else {
      flushList();
      blocks.push(`<p>${escapeXml(line)}</p>`);
    }
  }
  flushList();

  return blocks.join('\n');
}

/**
 * Extracts non-prose rich Confluence blocks (<table> and <ac:structured-macro>) from a section's
 * original Storage Format HTML so patching prose NEVER destroys embedded tables or macros!
 */
export function extractPreservedRichBlocks(sectionHtml: string): string[] {
  const preserved: string[] = [];
  const blockRegex = /<(table|ac:structured-macro)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(sectionHtml)) !== null) {
    preserved.push(match[0]);
  }
  return preserved;
}

/**
 * Splits a Confluence Storage Format page into ordered Heading-anchored sections.
 */
export function parseSopSections(storageHtml: string): SopSection[] {
  const headingRegex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const matches: Array<{ index: number; endIndex: number; level: number; heading: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = headingRegex.exec(storageHtml)) !== null) {
    matches.push({
      index: match.index,
      endIndex: match.index + match[0].length,
      level: Number(match[1]),
      heading: storageHtmlToPlainText(match[2]),
    });
  }

  if (matches.length === 0) {
    return [
      {
        id: 'section-0',
        heading: 'General Procedure',
        level: 2,
        html: storageHtml.trim(),
        plainText: storageHtmlToPlainText(storageHtml),
      },
    ];
  }

  const sections: SopSection[] = [];

  if (matches[0].index > 0) {
    const preambleHtml = storageHtml.slice(0, matches[0].index).trim();
    if (preambleHtml.length > 0) {
      sections.push({
        id: 'section-preamble',
        heading: 'Overview',
        level: 2,
        html: preambleHtml,
        plainText: storageHtmlToPlainText(preambleHtml),
      });
    }
  }

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : storageHtml.length;
    const bodyHtml = storageHtml.slice(current.endIndex, nextStart).trim();

    sections.push({
      id: `section-${i + 1}`,
      heading: current.heading,
      level: current.level,
      html: bodyHtml,
      plainText: storageHtmlToPlainText(bodyHtml),
    });
  }

  return sections;
}

/**
 * Reconstructs Confluence Storage Format HTML after applying block-preserving section patches
 * (retaining original <table> and <ac:structured-macro> blocks verbatim + emitting <ol>/<ul> lists)
 * and appends the SOPPulse Controlled CAPA Audit Trail macro with authenticated accountId.
 */
export function applySectionPatchesToStorageHtml(
  sop: SopDocument,
  updatedSectionsByHeading: Map<string, string>,
  auditMetadata: {
    proposalId: string;
    capaId?: string;
    complianceFramework?: string;
    faithfulnessScore: number;
    sourceIncidentKeys: string[];
    approvedBy: string;
    approverAccountId?: string;
    approverRole?: string;
    publishedAt: string;
  }
): string {
  const parsed = sop.sections.length > 0 ? sop.sections : parseSopSections(sop.rawStorageHtml);
  const rebuiltBlocks: string[] = [];

  for (const section of parsed) {
    if (section.heading.startsWith('SOPPulse Revision Audit Trail')) {
      continue;
    }

    const updatedPlain = updatedSectionsByHeading.get(section.heading);
    let bodyHtml: string;
    if (updatedPlain) {
      const preservedRich = extractPreservedRichBlocks(section.html);
      const patchedProse = plainTextToStorageHtml(updatedPlain);
      bodyHtml =
        preservedRich.length > 0
          ? `${patchedProse}\n${preservedRich.join('\n')}`
          : patchedProse;
    } else {
      bodyHtml = section.html;
    }

    if (section.id === 'section-preamble') {
      rebuiltBlocks.push(bodyHtml);
    } else {
      rebuiltBlocks.push(`<h${section.level}>${escapeXml(section.heading)}</h${section.level}>`);
      rebuiltBlocks.push(bodyHtml);
    }
  }

  const ticketList = auditMetadata.sourceIncidentKeys.join(', ');
  const frameworkLabel =
    auditMetadata.complianceFramework === 'ISO_13485_FDA_CAPA'
      ? 'ISO 13485 / FDA 21 CFR 820 (MedTech CAPA)'
      : auditMetadata.complianceFramework === 'GENERAL_OPS'
        ? 'Standard Controlled SOP'
        : 'ISO 9001 / IATF 16949 (Manufacturing CAPA)';

  const accountSuffix = auditMetadata.approverAccountId
    ? ` [accountId: ${auditMetadata.approverAccountId}]`
    : '';

  rebuiltBlocks.push('<h2>SOPPulse Revision Audit Trail (Controlled CAPA)</h2>');
  rebuiltBlocks.push(
    `<ac:structured-macro ac:name="info"><ac:rich-text-body>` +
      `<p><strong>Controlled CAPA Revision</strong> | CAPA ID: <code>${escapeXml(auditMetadata.capaId ?? 'PENDING-CAPA')}</code> | ` +
      `Standard: <strong>${escapeXml(frameworkLabel)}</strong> | Proposal: <code>${escapeXml(auditMetadata.proposalId)}</code></p>` +
      `<p><strong>Faithfulness Eval:</strong> ${auditMetadata.faithfulnessScore}% Grounded | ` +
      `<strong>Electronic Sign-off:</strong> ${escapeXml(auditMetadata.approvedBy)} (${escapeXml(auditMetadata.approverRole ?? 'Operations Supervisor')})${escapeXml(accountSuffix)} | ` +
      `<strong>Timestamp:</strong> ${escapeXml(auditMetadata.publishedAt)}</p>` +
      `<p><strong>Evidence Source JSM Incidents:</strong> ${escapeXml(ticketList)}</p>` +
      `</ac:rich-text-body></ac:structured-macro>`
  );

  return rebuiltBlocks.join('\n');
}

function extractEquipmentTags(title: string, text: string): string[] {
  const combined = `${title} ${text}`;
  const equipmentPattern = /\b(?:CNC|PUMP|PLC|AGV|TURBINE|VALVE|MOTOR|ROBOT)-[A-Z0-9-]+\b/gi;
  const matches = combined.match(equipmentPattern) ?? [];
  const unique = new Set(matches.map((m) => m.toUpperCase()));
  return Array.from(unique);
}

/**
 * Dynamically loads demo SOP seed data ONLY when demo mode is explicitly requested (P0-6).
 */
export async function getSeedSops(): Promise<SopDocument[]> {
  const { SEED_SOPS } = await import('../../scripts/seed-dataset');
  return SEED_SOPS.map((sop) => ({
    ...sop,
    sections: parseSopSections(sop.rawStorageHtml),
  }));
}

/**
 * Fetches live Confluence SOP pages with cursor pagination (up to maxPages, default 200).
 * Per P0-6: Throws directly on API errors unless demoModeFallback is explicitly enabled (true).
 */
export async function fetchConfluenceSops(
  spaceKey: string,
  options: { demoModeFallback?: boolean; maxPages?: number } = {}
): Promise<{ sops: SopDocument[]; source: 'LIVE_ATLASSIAN' | 'DEMO_SANDBOX' }> {
  const allowDemo = options.demoModeFallback === true;
  const maxPages = options.maxPages ?? 200;

  try {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { route, assumeTrustedRoute } = forgeApi;

    const spaceRes = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}&limit=5`, {
        headers: { Accept: 'application/json' },
      });

    if (!spaceRes.ok) {
      throw new Error(`Confluence space lookup failed: ${spaceRes.status}`);
    }

    const spaceData = (await spaceRes.json()) as {
      results?: Array<{ id: string; key: string; name: string }>;
    };
    const space = spaceData.results?.[0];
    if (!space) {
      throw new Error(`Confluence space "${spaceKey}" not found`);
    }

    interface RawConfluencePage {
      id: string;
      title: string;
      spaceId: string;
      version?: { number: number; createdAt?: string };
      body?: { storage?: { value?: string } };
      _links?: { webui?: string };
    }

    const allResults: RawConfluencePage[] = [];
    let nextCursorUrl: string | null = null;
    let pageIterations = 0;

    while (allResults.length < maxPages && pageIterations < 10) {
      pageIterations++;
      const reqRoute = nextCursorUrl
        ? assumeTrustedRoute(nextCursorUrl.startsWith('/wiki') ? nextCursorUrl : `/wiki${nextCursorUrl}`)
        : route`/wiki/api/v2/spaces/${space.id}/pages?body-format=storage&limit=50`;

      const pagesRes = await api
        .asApp()
        .requestConfluence(reqRoute, { headers: { Accept: 'application/json' } });

      if (!pagesRes.ok) {
        throw new Error(`Confluence pages fetch failed: ${pagesRes.status}`);
      }

      const pagesData = (await pagesRes.json()) as {
        results?: RawConfluencePage[];
        _links?: { next?: string };
      };
      allResults.push(...(pagesData.results ?? []));
      nextCursorUrl = pagesData._links?.next ?? null;
      if (!nextCursorUrl) break;
    }

    const liveSops: SopDocument[] = allResults
      .slice(0, maxPages)
      .filter((p) => p.body?.storage?.value)
      .map((p) => {
        const rawHtml = p.body?.storage?.value ?? '';
        const sections = parseSopSections(rawHtml);
        return {
          pageId: p.id,
          spaceId: p.spaceId,
          spaceKey: space.key,
          title: p.title,
          version: p.version?.number ?? 1,
          webUrl: p._links?.webui ? `/wiki${p._links.webui}` : undefined,
          equipmentTags: extractEquipmentTags(p.title, storageHtmlToPlainText(rawHtml)),
          sections,
          rawStorageHtml: rawHtml,
          updatedAt: p.version?.createdAt ?? new Date().toISOString(),
        };
      });

    if (liveSops.length > 0) {
      return { sops: liveSops, source: 'LIVE_ATLASSIAN' };
    }
    if (allowDemo) {
      return { sops: await getSeedSops(), source: 'DEMO_SANDBOX' };
    }
    return { sops: [], source: 'LIVE_ATLASSIAN' };
  } catch (err) {
    if (allowDemo) {
      return { sops: await getSeedSops(), source: 'DEMO_SANDBOX' };
    }
    throw err;
  }
}

export interface ConfluencePublishClient {
  getPageVersion: (pageId: string) => Promise<number>;
  updatePage: (params: {
    pageId: string;
    title: string;
    nextVersion: number;
    versionMessage: string;
    newStorageHtml: string;
  }) => Promise<void>;
}

/**
 * Publishes an updated SOP body as a new version in Confluence via REST API v2.
 *
 * - P1-7: Uses `api.asUser()` by default for interactive supervisor publishing so Confluence
 *   version history and RBAC honor the actual signing user's identity.
 * - P1-8: Strictly checks optimistic concurrency (`SOP_VERSION_CONFLICT`).
 * - P0-6: Throws directly on any failure; never fakes success.
 */
export async function publishConfluenceSopUpdate(params: {
  pageId: string;
  title: string;
  newStorageHtml: string;
  currentVersion: number;
  versionMessage: string;
  demoModeFallback?: boolean;
  useAsUser?: boolean;
  client?: ConfluencePublishClient;
}): Promise<{ newVersion: number; publishedToCloud: boolean }> {
  const allowDemo = params.demoModeFallback === true;

  if (params.pageId.startsWith('sop-page-')) {
    if (!allowDemo) {
      throw new Error(
        `Cannot publish synthetic demo page "${params.pageId}" while demoModeFallback is disabled.`
      );
    }
    if (params.client) {
      const latestVersion = await params.client.getPageVersion(params.pageId);
      assertNoSopVersionConflict(params.pageId, params.title, params.currentVersion, latestVersion);
    }
    return { newVersion: params.currentVersion + 1, publishedToCloud: false };
  }

  let latestVersion: number;
  if (params.client) {
    latestVersion = await params.client.getPageVersion(params.pageId);
    assertNoSopVersionConflict(params.pageId, params.title, params.currentVersion, latestVersion);
    const nextVersion = params.currentVersion + 1;
    await params.client.updatePage({
      pageId: params.pageId,
      title: params.title,
      nextVersion,
      versionMessage: params.versionMessage,
      newStorageHtml: params.newStorageHtml,
    });
    return { newVersion: nextVersion, publishedToCloud: true };
  }

  const forgeApi = await import('@forge/api');
  const api = forgeApi.default;
  const { route } = forgeApi;
  const caller = params.useAsUser !== false ? api.asUser() : api.asApp();

  const getRes = await caller.requestConfluence(route`/wiki/api/v2/pages/${params.pageId}`, {
    headers: { Accept: 'application/json' },
  });

  if (!getRes.ok) {
    const errBody = await getRes.text();
    throw new Error(`Confluence version pre-check failed (${getRes.status}): ${errBody}`);
  }

  const latest = (await getRes.json()) as { version?: { number?: number } };
  if (typeof latest.version?.number !== 'number') {
    throw new Error(`Confluence page "${params.pageId}" did not return a valid version number.`);
  }
  latestVersion = latest.version.number;

  // P1-8: Strictly block concurrent edit overwrite
  assertNoSopVersionConflict(params.pageId, params.title, params.currentVersion, latestVersion);

  const nextVersion = params.currentVersion + 1;
  const putRes = await caller.requestConfluence(route`/wiki/api/v2/pages/${params.pageId}`, {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: params.pageId,
      status: 'current',
      title: params.title,
      version: {
        number: nextVersion,
        message: params.versionMessage,
      },
      body: {
        representation: 'storage',
        value: params.newStorageHtml,
      },
    }),
  });

  if (!putRes.ok) {
    const errBody = await putRes.text();
    throw new Error(`Confluence update failed (${putRes.status}): ${errBody}`);
  }

  return { newVersion: nextVersion, publishedToCloud: true };
}
