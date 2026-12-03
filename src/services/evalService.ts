import type {
  ClaimVerdict,
  EvalClaim,
  EvalGateStatus,
  FaithfulnessReport,
  IncidentTicket,
  SectionDiff,
} from '../types/domain';
import { extractCitations } from './diffService';
import { completeWithLlm, parseJsonFromLlm, type LlmCompletionResult } from './llmProvider';

export type LlmJudgeCaller = typeof completeWithLlm;

const SAFETY_KEYWORD_PATTERNS: Array<{ label: string; regex: RegExp; isCritical: boolean }> = [
  { label: 'LOTO', regex: /\bloto(?:-[a-z0-9-]+)?\b/i, isCritical: true },
  { label: 'lockout', regex: /\blockout(?:\s*\/\s*tagout)?\b/i, isCritical: true },
  { label: 'PPE', regex: /\bppe\b/i, isCritical: true },
  { label: 'interlock', regex: /\binterlock\b/i, isCritical: true },
  { label: 'e-stop', regex: /\b(?:e-stop|emergency\s+stop)\b/i, isCritical: true },
  { label: 'ground', regex: /\bground(?:ing|ed)?\b/i, isCritical: true },
  { label: 'de-energize', regex: /\bde-?energiz(?:e|ed|ing)\b/i, isCritical: true },
  { label: 'do not', regex: /\b(?:do\s+not|don't)\b/i, isCritical: true },
  { label: 'never', regex: /\bnever\b/i, isCritical: true },
  { label: 'must', regex: /\bmust\b/i, isCritical: true },
];

const UNIT_PATTERN =
  '(?:°\\s*[cf]|(?<=\\s)[cf]\\b|l\\/min|ml\\/min|gpm|n\\s*[·-]\\s*m|nm|ft\\s*[·-]\\s*lb|lb\\s*[·-]\\s*ft|mpa|kpa|mmhg|bar|psi|kn|rpm|ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|ma|mv|kv|kw|mw|khz|hz|mm|cm|um|µm|micron|v|a|w)';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeUnitToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/°\s*/g, '')
    .replace(/n\s*[·-]\s*m\b/g, 'nm')
    .replace(/ft\s*[·-]\s*lb\b/g, 'ft-lb')
    .replace(/lb\s*[·-]\s*ft\b/g, 'ft-lb')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:seconds?|secs?)\b/g, '$1 sec')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:minutes?|mins?)\b/g, '$1 min')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:hours?|hrs?)\b/g, '$1 hr')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '$1%')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSearchCorpus(text: string): string {
  return text
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/°\s*([cf])\b/g, ' $1')
    .replace(/\bn\s*[·-]\s*m\b/g, 'nm')
    .replace(/\bft\s*[·-]\s*lb\b/g, 'ft-lb')
    .replace(/\blb\s*[·-]\s*ft\b/g, 'ft-lb')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:seconds?|secs?)\b/g, '$1 sec')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:minutes?|mins?)\b/g, '$1 min')
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:hours?|hrs?)\b/g, '$1 hr')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '$1%')
    .replace(/\s+/g, ' ');
}

/**
 * Exact token-boundary match (P0-2):
 * Prevents substring / approximate collisions:
 *  - "5 sec" will NOT match "15 sec"
 *  - "2 bar" will NOT match "1.2 bar"
 *  - "v4.2"  will NOT match "v4.21" or "v4.2.1"
 *  - "85%"   will NOT match "185%" or "85.5%"
 *  - "MF-400" will NOT match "MF-4000" or "XMF-400"
 */
export function containsExactToken(normalizedCorpus: string, normalizedToken: string): boolean {
  const token = normalizedToken.trim().toLowerCase();
  if (!token) return false;

  const patternBody = escapeRegex(token).replace(/\\ /g, '\\s+');
  const endsWithPercent = token.endsWith('%');

  // Cannot be immediately preceded by a digit, letter, or decimal point attached to a digit
  const lookbehind = '(?<![a-z0-9]|\\d\\.)';
  // Cannot be immediately followed by a digit, letter, or decimal point followed by a digit
  // (Allows trailing punctuation like period at end of sentence: "v4.2.")
  const lookahead = endsWithPercent ? '(?![a-z0-9])' : '(?![a-z0-9]|\\.\\d)';

  const regex = new RegExp(`${lookbehind}${patternBody}${lookahead}`, 'i');
  return regex.test(normalizedCorpus);
}

/**
 * Exact part/model identifier boundary match:
 * Prevents "MF-400" from matching "MF-4000", "MF-400-X", or "XMF-400".
 */
export function containsExactIdentifier(normalizedCorpus: string, identifier: string): boolean {
  const token = identifier.trim().toLowerCase();
  if (!token) return false;
  const patternBody = escapeRegex(token);
  const regex = new RegExp(`(?<![a-z0-9-])${patternBody}(?![a-z0-9-])`, 'i');
  return regex.test(normalizedCorpus);
}

/**
 * Extracts technical numeric parameters with units (P0-3), including %, MPa, kPa, kN,
 * N·m / N-m / Nm, ft-lb, ms, mA, mV, °F, °C, bar, psi, mmHg, L/min, RPM, firmware versions, etc.
 */
export function extractTechnicalMeasurements(text: string): string[] {
  const results = new Set<string>();

  // 1. Percentages (fixed boundary: % is \W so never use trailing \b)
  const pctMatches = text.match(/(?<![a-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?\s*%(?![a-z0-9])/gi) ?? [];
  for (const m of pctMatches) {
    results.add(normalizeUnitToken(m));
  }

  // 2. Numeric values with units (including N·m, N-m, ft-lb, MPa, kPa, kN, ms, mA, mV, °F, °C, etc.)
  const unitRegex = new RegExp(
    `(?<![a-z0-9.])\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*-?\\s*${UNIT_PATTERN}(?![a-z0-9])`,
    'gi'
  );
  const unitMatches = text.match(unitRegex) ?? [];
  for (const m of unitMatches) {
    results.add(normalizeUnitToken(m));
  }

  // 3. Firmware / software versions (e.g. v4.2, v4.21, v1.0.3)
  const verMatches = text.match(/(?<![a-z0-9])v\d+(?:\.\d+)+(?![a-z0-9.])/gi) ?? [];
  for (const m of verMatches) {
    results.add(m.toLowerCase());
  }

  return Array.from(results);
}

/**
 * Extracts industrial part codes, model numbers, alarm codes, and component identifiers
 * (e.g., MF-400, #OR-220-VT, E-402, F-901, K1/K2, F-IO, SC-220-STD, LOTO-220).
 */
export function extractPartAndCodeIdentifiers(text: string): string[] {
  const withoutCitations = text.replace(/\[[A-Z][A-Z0-9]+-\d+\]/g, '');
  const matches =
    withoutCitations.match(
      /(?:#?[A-Z]{1,6}-[A-Z0-9]{1,8}(?:-[A-Z0-9]{1,8})*|\bK1\/K2\b|\bF-IO\b|\bFKM-75\b|\bTi-6Al-4V\b|\bEcoCool-SX\b)/g
    ) ?? [];

  const ignored = new Set(['STEP', 'SOP', 'JSM', 'HMI', 'PLC', 'CNC', 'RUN', 'STOP', 'AUTO']);
  const results = new Set<string>();
  for (const m of matches) {
    const cleaned = m.replace(/^#/, '').toUpperCase();
    // Skip hyphenated unit forms like N-m / ft-lb
    if (/^(?:N-M|FT-LB|LB-FT|E-STOP)$/i.test(cleaned)) continue;
    if (!ignored.has(cleaned) && cleaned.length >= 3) {
      results.add(cleaned);
    }
  }
  return Array.from(results);
}

/**
 * Extracts standalone bare numbers with >= 2 digits (P0-3) after stripping step numbering
 * prefixes ("Step 12:", "12. "), ticket citations, part codes, and already-captured unit values.
 */
export function extractBareMultiDigitNumbers(text: string): string[] {
  const unitRegex = new RegExp(
    `(?<![a-z0-9.])\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*-?\\s*${UNIT_PATTERN}(?![a-z0-9])`,
    'gi'
  );

  const stripped = text
    // Strip leading step numbering like "Step 12:" or "12."
    .replace(/^\s*(?:step\s+\d+\s*[:.-]|\d+\s*[.)])\s*/i, '')
    // Strip inline citations like [OPS-101]
    .replace(/\[[A-Z][A-Z0-9]+-\d+\]/g, ' ')
    // Strip unit-bearing measurements FIRST (before hyphenated codes strip "ft-lb" / "N-m"!)
    .replace(unitRegex, ' ')
    // Strip percentages
    .replace(/(?<![a-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?\s*%/gi, ' ')
    // Strip firmware versions (v4.2)
    .replace(/\bv\d+(?:\.\d+)+\b/gi, ' ')
    // Strip hyphenated part/model codes (e.g. MF-400, #OR-220-VT, E-402, Ti-6Al-4V)
    .replace(/#?[A-Za-z]{1,8}-[A-Za-z0-9-]+\b/g, ' ');

  const bareMatches = stripped.match(/(?<![a-z0-9.-])\d+(?:,\d{3})*(?:\.\d+)?(?![a-z0-9.])/g) ?? [];
  const results = new Set<string>();
  for (const m of bareMatches) {
    const normalized = m.replace(/,/g, '');
    const integerPart = normalized.split('.')[0];
    if (integerPart.length >= 2) {
      results.add(normalized);
    }
  }
  return Array.from(results);
}

function extractKeyTerms(text: string): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'when', 'while',
    'before', 'after', 'until', 'must', 'only', 'step', 'verify', 'check', 'confirm',
    'updated', 'critical', 'warning', 'safety', 'obsolete', 'part', 'manual', 'mode',
    'then', 'than', 'using', 'used', 'both', 'full', 'first', 'pass', 'final', 'avoid',
  ]);
  const cleaned = text.replace(/\[[A-Z][A-Z0-9]+-\d+\]/g, '');
  return cleaned
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));
}

interface ExtractedRawClaim {
  claimId: string;
  text: string;
  sectionHeading: string;
  citedKeys: string[];
}

function stripStepPrefix(line: string): string {
  return line
    .replace(/^step\s+\d+\s*[:.-]\s*/i, '')
    .trim()
    .toLowerCase();
}

/**
 * Extracts atomic factual claims from every added line in the SOP section diffs,
 * automatically ignoring pure step-renumbering lines whose body is unchanged.
 */
export function extractClaimsFromSectionDiffs(sectionDiffs: SectionDiff[]): ExtractedRawClaim[] {
  const claims: ExtractedRawClaim[] = [];
  let counter = 1;

  for (const diff of sectionDiffs) {
    if (!diff.hasChanges) continue;
    const removedBodies = new Set(
      diff.lines.filter((l) => l.type === 'removed').map((l) => stripStepPrefix(l.content))
    );

    for (const line of diff.lines) {
      if (line.type !== 'added') continue;
      const trimmed = line.content.trim();
      if (trimmed.length < 10) continue;

      if (removedBodies.has(stripStepPrefix(trimmed))) {
        continue;
      }

      claims.push({
        claimId: `claim-${counter++}`,
        text: trimmed,
        sectionHeading: diff.sectionHeading,
        citedKeys: extractCitations(trimmed),
      });
    }
  }

  return claims;
}

/**
 * P0-4: Audits removed SOP lines for dropped safety steps, LOTO directives,
 * or unverified removal of measurements/part codes not superseded by source JSM tickets.
 */
function auditRemovedSafetyAndSpecs(
  sectionDiffs: SectionDiff[],
  sourceIncidents: IncidentTicket[],
  startClaimIdx: number
): { removalClaims: EvalClaim[]; hasCriticalSafetyRemoval: boolean } {
  const removalClaims: EvalClaim[] = [];
  let hasCriticalSafetyRemoval = false;
  let counter = startClaimIdx;

  const incidentEvidenceCorpus = normalizeSearchCorpus(
    sourceIncidents
      .map(
        (i) =>
          `${i.summary} ${i.description} ${i.resolutionNotes} ${i.comments.map((c) => c.body).join(' ')}`
      )
      .join('\n')
  );

  for (const diff of sectionDiffs) {
    if (!diff.hasChanges) continue;

    const addedOrContextLines = diff.lines.filter((l) => l.type === 'added' || l.type === 'context');
    const retainedText = addedOrContextLines.map((l) => l.content).join('\n');
    const retainedCorpus = normalizeSearchCorpus(retainedText);
    const retainedBodies = new Set(addedOrContextLines.map((l) => stripStepPrefix(l.content)));

    for (const line of diff.lines) {
      if (line.type !== 'removed') continue;
      const trimmed = line.content.trim();
      if (trimmed.length < 8) continue;

      // Ignore pure step-renumbering lines
      if (retainedBodies.has(stripStepPrefix(trimmed))) {
        continue;
      }

      // 1. Check safety keywords (LOTO, lockout, PPE, interlock, e-stop, ground, de-energize, do not, never, must)
      const droppedSafetyKeywords: string[] = [];
      for (const kw of SAFETY_KEYWORD_PATTERNS) {
        if (kw.regex.test(trimmed) && !kw.regex.test(retainedText)) {
          droppedSafetyKeywords.push(kw.label);
        }
      }

      // 2. Check measurements & part codes removed without equivalent preservation or explicit incident supersession
      const removedMeasurements = extractTechnicalMeasurements(trimmed);
      const unreplacedMeasurements = removedMeasurements.filter(
        (m) =>
          !containsExactToken(retainedCorpus, m) &&
          !containsExactToken(incidentEvidenceCorpus, m)
      );

      const removedParts = extractPartAndCodeIdentifiers(trimmed);
      const unreplacedParts = removedParts.filter(
        (p) =>
          !containsExactIdentifier(retainedCorpus, p) &&
          !containsExactIdentifier(incidentEvidenceCorpus, p)
      );

      if (droppedSafetyKeywords.length > 0) {
        hasCriticalSafetyRemoval = true;
        removalClaims.push({
          claimId: `claim-rem-${counter++}`,
          text: `[Removed SOP Line] ${trimmed}`,
          sectionHeading: diff.sectionHeading,
          citedKeys: [],
          verdict: 'UNSUPPORTED',
          matchedEvidence: 'Removed safety directive missing from proposed section',
          reasoning: `safety-step removal: removed line contains critical safety directive(s) (${droppedSafetyKeywords.join(', ')}) not preserved in the proposed SOP section.`,
        });
      } else if (unreplacedMeasurements.length > 0 || unreplacedParts.length > 0) {
        const missingSpecs = [...unreplacedMeasurements, ...unreplacedParts];
        const involvesLoto = missingSpecs.some((s) => /loto/i.test(s));
        if (involvesLoto) {
          hasCriticalSafetyRemoval = true;
        }
        removalClaims.push({
          claimId: `claim-rem-${counter++}`,
          text: `[Removed SOP Line] ${trimmed}`,
          sectionHeading: diff.sectionHeading,
          citedKeys: [],
          verdict: 'UNSUPPORTED',
          matchedEvidence: 'Removed specification not cited as obsolete in source JSM tickets',
          reasoning: `safety-step removal: removed specification(s) (${missingSpecs.join(', ')}) disappeared without equivalent replacement or explicit JSM supersession evidence.`,
        });
      }
    }
  }

  return { removalClaims, hasCriticalSafetyRemoval };
}

/**
 * Deterministic hybrid verifier (P0-2 + P0-3):
 * 1. Validates cited JSM keys actually exist in sourceIncidents.
 * 2. Enforces exact token-boundary verification on EVERY technical measurement,
 *    part/model identifier, and standalone >=2-digit bare number.
 * 3. Measures whole-word lexical alignment against the cited tickets' resolutionNotes & comments.
 */
function verifyClaimDeterministically(
  claim: ExtractedRawClaim,
  sourceIncidents: IncidentTicket[],
  originalSopContext: string
): EvalClaim {
  const incidentMap = new Map(sourceIncidents.map((i) => [i.key.toUpperCase(), i]));
  const invalidCitations = claim.citedKeys.filter((k) => !incidentMap.has(k.toUpperCase()));

  if (invalidCitations.length > 0) {
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: claim.citedKeys,
      verdict: 'CONTRADICTED',
      matchedEvidence: 'None — fabricated ticket reference detected',
      reasoning: `Fabricated or out-of-scope citation(s): ${invalidCitations.join(', ')} not found in source JSM incident cluster.`,
    };
  }

  const relevantIncidents =
    claim.citedKeys.length > 0
      ? claim.citedKeys.map((k) => incidentMap.get(k.toUpperCase())!).filter(Boolean)
      : sourceIncidents;

  const evidenceRaw = relevantIncidents
    .map(
      (i) =>
        `[${i.key}] ${i.summary} ${i.description} ${i.resolutionNotes} ${i.comments.map((c) => c.body).join(' ')}`
    )
    .join('\n');

  const combinedAllowedCorpus = normalizeSearchCorpus(`${evidenceRaw}\n${originalSopContext}`);
  const incidentOnlyCorpus = normalizeSearchCorpus(evidenceRaw);

  // Check 1: Every numeric measurement / percentage / firmware version MUST match on exact token boundaries
  const measurements = extractTechnicalMeasurements(claim.text);
  const ungroundedMeasurements = measurements.filter(
    (m) => !containsExactToken(combinedAllowedCorpus, m)
  );

  // Check 2: Every industrial part code / alarm ID MUST match on exact identifier boundaries
  const partCodes = extractPartAndCodeIdentifiers(claim.text);
  const ungroundedParts = partCodes.filter(
    (code) => !containsExactIdentifier(combinedAllowedCorpus, code)
  );

  // Check 3: Every bare multi-digit number (>= 2 digits, excluding step numbers) MUST match on exact boundaries
  const bareNumbers = extractBareMultiDigitNumbers(claim.text);
  const ungroundedBareNumbers = bareNumbers.filter(
    (num) => !containsExactToken(combinedAllowedCorpus, num)
  );

  if (
    ungroundedMeasurements.length > 0 ||
    ungroundedParts.length > 0 ||
    ungroundedBareNumbers.length > 0
  ) {
    const missing = [...ungroundedMeasurements, ...ungroundedParts, ...ungroundedBareNumbers];
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: claim.citedKeys,
      verdict: 'CONTRADICTED',
      matchedEvidence: relevantIncidents[0]?.resolutionNotes.slice(0, 160) ?? 'No matching evidence',
      reasoning: `Ungrounded technical parameter/part code(s) not present in source JSM tickets: ${missing.join(', ')}. Potential LLM hallucination.`,
    };
  }

  // Check 4: Whole-word lexical grounding ratio against the source incidents themselves
  const keyTerms = extractKeyTerms(claim.text);
  const incidentWordSet = new Set(
    incidentOnlyCorpus.replace(/[^a-z0-9-]+/g, ' ').split(/\s+/).filter(Boolean)
  );
  const matchedTerms = keyTerms.filter((t) => {
    if (incidentWordSet.has(t)) return true;
    if (t.length >= 5) {
      for (const word of incidentWordSet) {
        if (word.startsWith(t.slice(0, 5)) || t.startsWith(word.slice(0, 5))) {
          return true;
        }
      }
    }
    return false;
  });
  const groundingRatio = keyTerms.length > 0 ? matchedTerms.length / keyTerms.length : 1;

  const bestIncident = relevantIncidents[0];
  const snippet = bestIncident
    ? `[${bestIncident.key}] ${bestIncident.resolutionNotes.slice(0, 190)}${bestIncident.resolutionNotes.length > 190 ? '...' : ''}`
    : 'No source incident linked';

  if (claim.citedKeys.length === 0) {
    if (groundingRatio >= 0.45) {
      return {
        claimId: claim.claimId,
        text: claim.text,
        sectionHeading: claim.sectionHeading,
        citedKeys: [],
        verdict: 'PARTIALLY_SUPPORTED',
        matchedEvidence: snippet,
        reasoning: `Factually aligns with incident evidence (${Math.round(groundingRatio * 100)}% term match) but lacks an explicit [KEY] citation.`,
      };
    }
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: [],
      verdict: 'UNSUPPORTED',
      matchedEvidence: 'No matching JSM incident evidence found',
      reasoning: `Low evidence overlap (${Math.round(groundingRatio * 100)}%) and no source ticket citation.`,
    };
  }

  if (groundingRatio >= 0.42) {
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: claim.citedKeys,
      verdict: 'SUPPORTED',
      matchedEvidence: snippet,
      reasoning: `All technical parameters (${measurements.length + partCodes.length + bareNumbers.length}) verified on exact token boundaries against cited JSM tickets with ${Math.round(groundingRatio * 100)}% key-term grounding.`,
    };
  }

  if (groundingRatio >= 0.30) {
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: claim.citedKeys,
      verdict: 'PARTIALLY_SUPPORTED',
      matchedEvidence: snippet,
      reasoning: `Partial alignment (${Math.round(groundingRatio * 100)}% term overlap) with cited JSM tickets; supervisor should review wording.`,
    };
  }

  return {
    claimId: claim.claimId,
    text: claim.text,
    sectionHeading: claim.sectionHeading,
    citedKeys: claim.citedKeys,
    verdict: 'UNSUPPORTED',
    matchedEvidence: snippet,
    reasoning: `Claim content is insufficiently supported by the cited JSM ticket(s) (${Math.round(groundingRatio * 100)}% overlap).`,
  };
}

interface LlmJudgeResponse {
  verdicts: Array<{
    claimId: string;
    verdict: ClaimVerdict;
    reasoning: string;
  }>;
}

/**
 * Evaluates an SOP revision draft's faithfulness to its source JSM incident tickets.
 *
 * Uses a two-layer defense:
 * - Layer 1 (Deterministic Guardrail): Exact token-boundary verification of citations, units,
 *   part codes, bare >=2-digit numbers, and removed safety/LOTO steps.
 * - Layer 2 (Independent LLM-as-a-Judge via Claude Sonnet 5.5): Semantic entailment check.
 *   Per P0-5, if the LLM Judge is unavailable or returns unparseable JSON, `judgeUnavailable`
 *   is set to `true`, `modelUsed` is marked `deterministic-only`, and `gateStatus` is downgraded
 *   to at least `WARN` (never silently PASS).
 */
export async function evaluateSopDraftFaithfulness(params: {
  proposalId: string;
  sectionDiffs: SectionDiff[];
  sourceIncidents: IncidentTicket[];
  gateThreshold?: number;
  enableLlmJudge?: boolean;
  llmJudgeCaller?: LlmJudgeCaller;
}): Promise<FaithfulnessReport> {
  const gateThreshold = params.gateThreshold ?? 85;
  const rawClaims = extractClaimsFromSectionDiffs(params.sectionDiffs);
  const originalSopContext = params.sectionDiffs.map((d) => d.originalText).join('\n');

  // Layer 1A: Deterministic Guardrail on Added/Modified Lines
  const deterministicAddedClaims = rawClaims.map((claim) =>
    verifyClaimDeterministically(claim, params.sourceIncidents, originalSopContext)
  );

  // Layer 1B: Audit Removed Lines for Safety-Step / LOTO / Unreplaced Spec Removals (P0-4)
  const { removalClaims, hasCriticalSafetyRemoval } = auditRemovedSafetyAndSpecs(
    params.sectionDiffs,
    params.sourceIncidents,
    rawClaims.length + 1
  );

  let finalAddedClaims = deterministicAddedClaims;
  let modelUsed = 'deterministic-only';
  let judgeUnavailable = false;
  let judgeErrorReason: string | undefined;

  // Layer 2: Independent LLM-as-a-Judge Verification (P0-5 fail-safe)
  if (params.enableLlmJudge !== false && rawClaims.length > 0) {
    const incidentContext = params.sourceIncidents
      .map(
        (i) =>
          `[${i.key}] Summary: ${i.summary}\nResolution: ${i.resolutionNotes}\nComments: ${i.comments.map((c) => c.body).join(' | ')}`
      )
      .join('\n\n');

    const claimsPayload = rawClaims
      .map((c) => `${c.claimId} (${c.sectionHeading}): ${c.text}`)
      .join('\n');

    const callJudge = params.llmJudgeCaller ?? completeWithLlm;
    let llmJudge: LlmCompletionResult | null = null;
    try {
      llmJudge = await callJudge({
        tier: 'sonnet', // Stronger Independent Judge: claude-sonnet-5-5 auditing claude-haiku-5-5 drafts
        messages: [
          {
            role: 'system',
            content:
              'You are an independent faithfulness auditor for industrial SOP updates. Judge whether each claim is strictly entailed by the source JSM tickets. Return ONLY JSON.',
          },
          {
            role: 'user',
            content: `Evaluate each proposed SOP claim strictly against the source JSM incident tickets.
Verdicts: SUPPORTED | PARTIALLY_SUPPORTED | UNSUPPORTED | CONTRADICTED.

SOURCE JSM INCIDENTS:
${incidentContext}

PROPOSED CLAIMS:
${claimsPayload}

Return JSON:
{"verdicts":[{"claimId":"claim-1","verdict":"SUPPORTED","reasoning":"brief reason"}]}`,
          },
        ],
        maxTokens: 1500,
      });
    } catch (err) {
      judgeUnavailable = true;
      judgeErrorReason = err instanceof Error ? err.message : String(err);
    }

    if (!llmJudge) {
      judgeUnavailable = true;
      judgeErrorReason = judgeErrorReason ?? 'LLM judge returned null or unavailable';
      modelUsed = 'deterministic-only';
    } else {
      const parsed = parseJsonFromLlm<LlmJudgeResponse>(llmJudge.text);
      if (parsed && Array.isArray(parsed.verdicts) && parsed.verdicts.length > 0) {
        const verdictOrder: Record<ClaimVerdict, number> = {
          SUPPORTED: 3,
          PARTIALLY_SUPPORTED: 2,
          UNSUPPORTED: 1,
          CONTRADICTED: 0,
        };
        const judgeMap = new Map(parsed.verdicts.map((v) => [v.claimId, v]));

        // Conservative merge: keep the stricter verdict between deterministic guardrail & LLM judge
        finalAddedClaims = deterministicAddedClaims.map((det) => {
          const llmVerdict = judgeMap.get(det.claimId);
          if (!llmVerdict || !(llmVerdict.verdict in verdictOrder)) return det;
          if (verdictOrder[llmVerdict.verdict] < verdictOrder[det.verdict]) {
            return {
              ...det,
              verdict: llmVerdict.verdict,
              reasoning: `[LLM Judge] ${llmVerdict.reasoning}`,
            };
          }
          return det;
        });
        modelUsed = `hybrid:${llmJudge.engine}+guardrail`;
      } else {
        judgeUnavailable = true;
        judgeErrorReason = 'LLM judge output failed JSON schema parsing';
        modelUsed = 'deterministic-only';
      }
    }
  }

  const finalClaims = [...finalAddedClaims, ...removalClaims];

  const totalClaims = finalClaims.length;
  const supportedClaims = finalClaims.filter((c) => c.verdict === 'SUPPORTED').length;
  const partiallySupportedClaims = finalClaims.filter(
    (c) => c.verdict === 'PARTIALLY_SUPPORTED'
  ).length;
  const unsupportedClaims = finalClaims.filter((c) => c.verdict === 'UNSUPPORTED').length;
  const contradictedClaims = finalClaims.filter((c) => c.verdict === 'CONTRADICTED').length;

  const faithfulnessScore =
    totalClaims === 0
      ? 100
      : Math.round(((supportedClaims + 0.5 * partiallySupportedClaims) / totalClaims) * 100);

  const validKeySet = new Set(params.sourceIncidents.map((i) => i.key.toUpperCase()));
  const citedCount = finalAddedClaims.filter(
    (c) => c.citedKeys.length > 0 && c.citedKeys.every((k) => validKeySet.has(k.toUpperCase()))
  ).length;
  const citationCoverage =
    finalAddedClaims.length === 0
      ? 100
      : Math.round((citedCount / finalAddedClaims.length) * 100);

  const hallucinationFlags = finalClaims
    .filter((c) => c.verdict === 'CONTRADICTED' || c.verdict === 'UNSUPPORTED')
    .map((c) => `[${c.verdict}] ${c.sectionHeading}: ${c.reasoning}`);

  if (judgeUnavailable) {
    hallucinationFlags.push(
      `[JUDGE_UNAVAILABLE] Independent LLM judge unavailable (${judgeErrorReason ?? 'fallback'}) — running deterministic-only; manual supervisor review required.`
    );
  }

  let gateStatus: EvalGateStatus = 'PASS';
  if (hasCriticalSafetyRemoval || contradictedClaims > 0 || faithfulnessScore < 70) {
    gateStatus = 'BLOCK';
  } else if (
    judgeUnavailable ||
    unsupportedClaims > 0 ||
    faithfulnessScore < gateThreshold
  ) {
    gateStatus = 'WARN';
  }

  return {
    proposalId: params.proposalId,
    evaluatedAt: new Date().toISOString(),
    modelUsed,
    judgeUnavailable,
    judgeErrorReason,
    totalClaims,
    supportedClaims,
    partiallySupportedClaims,
    unsupportedClaims,
    contradictedClaims,
    faithfulnessScore,
    citationCoverage,
    gateStatus,
    gateThreshold,
    hallucinationFlags,
    claims: finalClaims,
  };
}
