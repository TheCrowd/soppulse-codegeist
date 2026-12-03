import type {
  IncidentTicket,
  SopDocument,
  SopEffectivenessRecord,
  SopProposal,
} from '../types/domain';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function sopMatchesIncident(sop: SopDocument, incident: IncidentTicket, linkedKeys: Set<string>): boolean {
  if (linkedKeys.has(incident.key.toUpperCase())) return true;

  const eq = incident.equipmentId.toLowerCase();
  if (eq && eq !== 'unclassified-asset') {
    if (sop.title.toLowerCase().includes(eq)) return true;
    if (sop.equipmentTags.some((t) => t.toLowerCase() === eq || t.toLowerCase().includes(eq))) {
      return true;
    }
  }

  return false;
}

/**
 * ISO 9001 / ISO 13485 CAPA Effectiveness Verification (Opus Tier-1 #2):
 * For every SOP, compares closed JSM incident recurrence in the N-day window BEFORE
 * the published CAPA revision vs. the N-day window AFTER publication.
 * Produces verifiable, audit-ready recurrence metrics ("Recurrence ↓ 67%") with zero fabricated numbers.
 */
export function computeSopEffectivenessMatrix(params: {
  sops: SopDocument[];
  proposals: SopProposal[];
  incidents: IncidentTicket[];
  windowDays?: number;
  now?: Date;
}): {
  bySopPageId: Record<string, SopEffectivenessRecord>;
  overallReductionPct: number | null;
  verifiedCapaCount: number;
} {
  const windowDays = Math.max(14, params.windowDays ?? 30);
  const windowMs = windowDays * MS_PER_DAY;
  const nowMs = (params.now ?? new Date()).getTime();

  const bySopPageId: Record<string, SopEffectivenessRecord> = {};
  let totalPreVerified = 0;
  let totalPostVerified = 0;
  let verifiedCapaCount = 0;

  for (const sop of params.sops) {
    const sopProposals = params.proposals.filter((p) => p.sopPageId === sop.pageId);
    const publishedProp = sopProposals
      .filter((p) => p.status === 'PUBLISHED' && p.publishedAt)
      .sort((a, b) => new Date(b.publishedAt!).getTime() - new Date(a.publishedAt!).getTime())[0];

    const linkedKeys = new Set(
      sopProposals.flatMap((p) => p.sourceIncidents.map((i) => i.key.toUpperCase()))
    );

    const matchingIncidents = params.incidents.filter((inc) =>
      sopMatchesIncident(sop, inc, linkedKeys)
    );

    const primaryEquipment =
      publishedProp?.equipmentId ??
      sopProposals[0]?.equipmentId ??
      sop.equipmentTags[0]?.toUpperCase() ??
      'GENERAL-SOP';

    // Anchor timestamp: explicit CAPA publication first; otherwise existing revised SOP (v > 1) updatedAt
    const publishedAt = publishedProp?.publishedAt ?? (sop.version > 1 ? sop.updatedAt : undefined);
    const publishedVersion = publishedProp?.sopNewVersion ?? sop.version;

    if (!publishedAt) {
      bySopPageId[sop.pageId] = {
        sopPageId: sop.pageId,
        sopTitle: sop.title,
        equipmentId: primaryEquipment,
        status: 'NO_PUBLISHED_CAPA',
        publishedVersion,
        windowDays,
        prePublishIncidents: matchingIncidents.length,
        postPublishIncidents: 0,
        recurrenceDeltaPct: null,
      };
      continue;
    }

    const anchorMs = new Date(publishedAt).getTime();
    if (!Number.isFinite(anchorMs)) {
      bySopPageId[sop.pageId] = {
        sopPageId: sop.pageId,
        sopTitle: sop.title,
        equipmentId: primaryEquipment,
        status: 'MONITORING',
        publishedVersion,
        publishedAt,
        capaId: publishedProp?.capaSignOff?.capaId,
        windowDays,
        prePublishIncidents: 0,
        postPublishIncidents: 0,
        recurrenceDeltaPct: null,
      };
      continue;
    }

    let preCount = 0;
    let postCount = 0;
    for (const inc of matchingIncidents) {
      const closedMs = new Date(inc.closedAt).getTime();
      if (!Number.isFinite(closedMs)) continue;
      if (closedMs <= anchorMs && closedMs >= anchorMs - windowMs) {
        preCount++;
      } else if (closedMs > anchorMs && closedMs <= anchorMs + windowMs) {
        postCount++;
      }
    }

    const elapsedDays = Math.max(0, (nowMs - anchorMs) / MS_PER_DAY);
    let recurrenceDeltaPct: number | null = null;
    let status: SopEffectivenessRecord['status'] = 'MONITORING';

    if (preCount > 0) {
      recurrenceDeltaPct = Math.round(((postCount - preCount) / preCount) * 100);
      if (recurrenceDeltaPct < 0 && (elapsedDays >= 1 || postCount > 0)) {
        status = 'VERIFIED_REDUCTION';
        totalPreVerified += preCount;
        totalPostVerified += postCount;
        verifiedCapaCount++;
      } else if (recurrenceDeltaPct > 0) {
        status = 'REGRESSION';
        totalPreVerified += preCount;
        totalPostVerified += postCount;
        verifiedCapaCount++;
      } else {
        // Freshly published CAPA (< 24h ago, 0 post-publish incidents so far) -> Monitoring
        status = 'MONITORING';
      }
    } else if (publishedProp) {
      status = 'MONITORING';
    } else {
      // Revised baseline SOP with 0 incidents before & after -> healthy monitoring
      status = 'MONITORING';
    }

    bySopPageId[sop.pageId] = {
      sopPageId: sop.pageId,
      sopTitle: sop.title,
      equipmentId: primaryEquipment,
      status,
      publishedVersion,
      publishedAt,
      capaId: publishedProp?.capaSignOff?.capaId,
      windowDays,
      prePublishIncidents: preCount,
      postPublishIncidents: postCount,
      recurrenceDeltaPct,
    };
  }

  const overallReductionPct =
    totalPreVerified > 0
      ? Math.round(((totalPreVerified - totalPostVerified) / totalPreVerified) * 100)
      : null;

  return {
    bySopPageId,
    overallReductionPct,
    verifiedCapaCount,
  };
}
