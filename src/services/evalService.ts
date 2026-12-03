import type {
  ClaimVerdict,
  CorroborationStatus,
  EvalClaim,
  EvalGateStatus,
  FaithfulnessReport,
  IncidentTicket,
  SectionDiff,
} from '../types/domain';
import { extractCitations } from './diffService';
import { isTrustedComment } from './jsmService';
import { completeWithLlm, parseJsonFromLlm, type LlmCompletionResult } from './llmProvider';

export type LlmJudgeCaller = typeof completeWithLlm;

const SAFETY_KEYWORD_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'LOTO', regex: /\bloto(?:-[a-z0-9-]+)?\b/i },
  { label: 'lockout', regex: /\blockout(?:\s*\/\s*tagout)?\b/i },
  { label: 'PPE', regex: /\bppe\b/i },
  { label: 'interlock', regex: /\binterlock\b/i },
  { label: 'e-stop', regex: /\b(?:e-stop|emergency\s+stop)\b/i },
  { label: 'ground', regex: /\bground(?:ing|ed)?\b/i },
  { label: 'de-energize', regex: /\bde-?energiz(?:e|ed|ing)\b/i },
  { label: 'do not', regex: /\b(?:do\s+not|don't)\b/i },
  { label: 'never', regex: /\bnever\b/i },
  { label: 'must', regex: /\bmust\b/i },
];

const NEGATION_PATTERN = /\b(?:do\s+not|don't|never|must\s+not|mustn't|cannot|can't|prohibited|forbidden)\b/i;

const SAFETY_PREREQUISITE_PATTERN = /\b(?:loto(?:-[a-z0-9-]+)?|lockout|tagout|de-?energiz(?:e|ed|ing)|isolate\s+(?:power|breaker|pump|supply)|bleed\s+residual|ground(?:ing)?)\b/i;

const DANGEROUS_BYPASS_VERB = '\\b(?:bypass|skip|override|disable|defeat|jumper|remove|disconnect)\\w*\\b';
const SAFETY_OBJECT_TARGET =
  '\\b(?:interlock|guard|guarding|loto(?:-[a-z0-9-]+)?|lockout|e-stop|emergency\\s+stop|safety\\s+(?:relay|switch|circuit|curtain|sensor|valve|interlock)|light\\s+curtain|ppe)\\b';

const UNIT_PATTERN =
  '(?:°\\s*[cf]|(?<=\\s)[cf]\\b|l\\/min|ml\\/min|gpm|n\\s*[·-]\\s*m|nm|ft\\s*[·-]\\s*lb|lb\\s*[·-]\\s*ft|mpa|kpa|mmhg|bar|psi|kn|rpm|ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|ma|mv|kv|kw|mw|khz|hz|mm|cm|um|µm|micron|inches|inch|in\\b|v|a|w)';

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
    .replace(/\b(?:inches|inch)\b/g, 'in')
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
    .replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:inches|inch)\b/g, '$1 in')
    // Expand range bounds in corpus too (e.g., "5-10 min" -> "5 min 10 min") so grounded range queries match both bounds
    .replace(
      /(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|bar|psi|mpa|kpa|kn|nm|ft-lb|ms|ma|mv|mm|cm|in|c|f|%)\b/gi,
      (_m, low, high, unit) => `${low} ${unit} ${high} ${unit}`
    )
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
 */
export function containsExactToken(normalizedCorpus: string, normalizedToken: string): boolean {
  const token = normalizedToken.trim().toLowerCase();
  if (!token) return false;

  const patternBody = escapeRegex(token).replace(/\\ /g, '\\s+');
  const endsWithPercent = token.endsWith('%');

  const lookbehind = '(?<![a-z0-9]|\\d\\.)';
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
 * Extracts technical numeric parameters with units (P0-3), including:
 * - Percentages (%)
 * - Range expressions ("2–3 min", "2-3 in", "5 to 10 bar") extracting BOTH lower and upper bounds
 *   with their unit so single-digit lower bounds like "2 min" are never missed!
 * - Engineering units: MPa, kPa, kN, N·m/N-m/Nm, ft-lb, ms, mA, mV, °F, °C, in/inch/inches, bar, psi, mmHg, L/min, RPM
 * - Firmware versions (v4.2, v4.21)
 */
export function extractTechnicalMeasurements(text: string): string[] {
  const results = new Set<string>();

  // 1. Range expressions with units: e.g. "2–3 min", "2-3 bar", "1.5–2.5 in", "5 to 10%"
  const rangeRegex = new RegExp(
    `(?<![a-z0-9.])(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(?:[-–—]|\\bto\\b)\\s*(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(%|${UNIT_PATTERN})(?![a-z0-9])`,
    'gi'
  );
  let rangeMatch: RegExpExecArray | null;
  while ((rangeMatch = rangeRegex.exec(text)) !== null) {
    const [, low, high, unit] = rangeMatch;
    results.add(normalizeUnitToken(`${low} ${unit}`));
    results.add(normalizeUnitToken(`${high} ${unit}`));
  }

  // 2. Standalone percentages (% is \W so never use trailing \b)
  const pctMatches = text.match(/(?<![a-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?\s*%(?![a-z0-9])/gi) ?? [];
  for (const m of pctMatches) {
    results.add(normalizeUnitToken(m));
  }

  // 3. Standalone numeric values with units (including "in" / "inch" / "inches")
  const unitRegex = new RegExp(
    `(?<![a-z0-9.])\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*-?\\s*${UNIT_PATTERN}(?![a-z0-9])`,
    'gi'
  );
  const unitMatches = text.match(unitRegex) ?? [];
  for (const m of unitMatches) {
    results.add(normalizeUnitToken(m));
  }

  // 4. Firmware / software versions (e.g. v4.2, v4.21, v1.0.3)
  const verMatches = text.match(/(?<![a-z0-9])v\d+(?:\.\d+)+(?![a-z0-9.])/gi) ?? [];
  for (const m of verMatches) {
    results.add(m.toLowerCase());
  }

  return Array.from(results);
}

/**
 * Extracts industrial part codes, model numbers, alarm codes, and component identifiers.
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
    if (/^(?:N-M|FT-LB|LB-FT|E-STOP)$/i.test(cleaned)) continue;
    if (!ignored.has(cleaned) && cleaned.length >= 3) {
      results.add(cleaned);
    }
  }
  return Array.from(results);
}

/**
 * Extracts standalone bare numbers with >= 2 digits after stripping step prefixes,
 * citations, ranges/unit-bearing values, firmware versions, and part codes.
 */
export function extractBareMultiDigitNumbers(text: string): string[] {
  const rangeRegex = new RegExp(
    `(?<![a-z0-9.])\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:[-–—]|\\bto\\b)\\s*\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:%|${UNIT_PATTERN})(?![a-z0-9])`,
    'gi'
  );
  const unitRegex = new RegExp(
    `(?<![a-z0-9.])\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*-?\\s*${UNIT_PATTERN}(?![a-z0-9])`,
    'gi'
  );

  const stripped = text
    .replace(/^\s*(?:step\s+\d+\s*[:.-]|\d+\s*[.)])\s*/i, '')
    .replace(/\[[A-Z][A-Z0-9]+-\d+\]/g, ' ')
    .replace(rangeRegex, ' ')
    .replace(unitRegex, ' ')
    .replace(/(?<![a-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?\s*%/gi, ' ')
    .replace(/\bv\d+(?:\.\d+)+\b/gi, ' ')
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

/**
 * Detects unsafe affirmative bypass/disable directives targeting safety mechanisms
 * (e.g. "Bypass interlock", "Disable LOTO", "Skip safety guard") without a preceding negation.
 */
export function detectsUnsafeSafetyBypass(text: string): string | null {
  const sentences = text.split(/(?<=[.!?;])\s+|\n+/);
  const forwardRegex = new RegExp(
    `${DANGEROUS_BYPASS_VERB}(?:\\s+(?:the|all|any|active|primary|line|machine|safety)){0,3}\\s+${SAFETY_OBJECT_TARGET}`,
    'i'
  );

  for (const sentence of sentences) {
    const match = forwardRegex.exec(sentence);
    if (!match) continue;
    const prefixBeforeMatch = sentence.slice(0, match.index);
    // Allow explicitly negated prohibitions like "Do not bypass interlock" or "Never disable safety guard"
    if (NEGATION_PATTERN.test(prefixBeforeMatch)) {
      continue;
    }
    return match[0];
  }

  return null;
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

function contentWordSet(text: string): Set<string> {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'step', 'into', 'then', 'when', 'all', 'any',
  ]);
  const cleaned = text
    .replace(/^\s*(?:step\s+\d+\s*[:.-]|\d+\s*[.)])\s*/i, '')
    .replace(/\[[A-Z][A-Z0-9]+-\d+\]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ');
  return new Set(cleaned.split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w)));
}

function overlapRatio(source: Set<string>, target: Set<string>): number {
  if (source.size === 0) return 0;
  let hits = 0;
  for (const w of source) {
    if (target.has(w)) hits++;
  }
  return hits / source.size;
}

interface ExtractedRawClaim {
  claimId: string;
  text: string;
  sectionHeading: string;
  citedKeys: string[];
}

function stripStepPrefix(line: string): string {
  return line
    .replace(/^\s*(?:step\s+\d+\s*[:.-]|\d+\s*[.)])\s*/i, '')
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
 * P0-4 (Hardened Per-Line Audit + Ordering Check):
 * 1. Per-Line Safety Removal & Negation-Loss Check:
 *    Every removed line containing safety keywords (LOTO, lockout, PPE, interlock, e-stop,
 *    ground, de-energize, do not, never, must) MUST have a semantically equivalent surviving
 *    line in the proposed section that preserves BOTH its core meaning (>= 60% content overlap)
 *    AND its safety keywords AND any negation words (do not/never/must not).
 *    Simply mentioning "LOTO" in some unrelated line does NOT excuse deleting
 *    "Apply LOTO before opening panel"! Missing or polarity-flipped -> BLOCK!
 * 2. Unreplaced Specs Check: removed measurements/part codes not superseded in JSM -> WARN (BLOCK if LOTO).
 * 3. Safety Step Ordering Check: if a LOTO/de-energize prerequisite line is pushed behind an
 *    action step that originally followed it -> UNSUPPORTED "safety-step reordering" -> at least WARN.
 */
function auditRemovedSafetyAndOrdering(
  sectionDiffs: SectionDiff[],
  sourceIncidents: IncidentTicket[],
  startClaimIdx: number
): {
  auditClaims: EvalClaim[];
  hasCriticalSafetyViolation: boolean;
  hasOrderingWarning: boolean;
} {
  const auditClaims: EvalClaim[] = [];
  let hasCriticalSafetyViolation = false;
  let hasOrderingWarning = false;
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

    const survivingLines = diff.lines.filter((l) => l.type === 'added' || l.type === 'context');
    const survivingText = survivingLines.map((l) => l.content).join('\n');
    const survivingCorpus = normalizeSearchCorpus(survivingText);
    const survivingBodies = new Set(survivingLines.map((l) => stripStepPrefix(l.content)));

    // --- 1. Per-line check on every removed line ---
    for (const line of diff.lines) {
      if (line.type !== 'removed') continue;
      const trimmed = line.content.trim();
      if (trimmed.length < 8) continue;

      // Exact renumbering of unchanged line is safe
      if (survivingBodies.has(stripStepPrefix(trimmed))) {
        continue;
      }

      const lineSafetyKeywords = SAFETY_KEYWORD_PATTERNS.filter((kw) => kw.regex.test(trimmed));
      const lineHasNegation = NEGATION_PATTERN.test(trimmed);

      if (lineSafetyKeywords.length > 0) {
        const removedWords = contentWordSet(trimmed);

        // Must find a SINGLE surviving line that preserves this specific safety rule
        const preservedByEquivalentLine = survivingLines.some((candidate) => {
          const candText = candidate.content;
          const allKeywordsPresent = lineSafetyKeywords.every((kw) => kw.regex.test(candText));
          if (!allKeywordsPresent) return false;
          if (lineHasNegation && !NEGATION_PATTERN.test(candText)) return false;
          const candWords = contentWordSet(candText);
          return overlapRatio(removedWords, candWords) >= 0.6;
        });

        if (!preservedByEquivalentLine) {
          hasCriticalSafetyViolation = true;
          const labels = lineSafetyKeywords.map((k) => k.label).join(', ');
          // Check if a surviving line dropped negation (polarity inversion!)
          const polarityFlipped =
            lineHasNegation &&
            survivingLines.some((candidate) => {
              const candWords = contentWordSet(candidate.content);
              return overlapRatio(removedWords, candWords) >= 0.4 && !NEGATION_PATTERN.test(candidate.content);
            });

          auditClaims.push({
            claimId: `claim-rem-${counter++}`,
            text: `[Removed Safety Line] ${trimmed}`,
            sectionHeading: diff.sectionHeading,
            citedKeys: [],
            verdict: 'UNSUPPORTED',
            matchedEvidence: polarityFlipped
              ? 'Safety prohibition negation dropped in rewritten line'
              : 'No equivalent surviving line preserves this specific safety instruction',
            reasoning: polarityFlipped
              ? `safety-step removal (polarity inversion): safety prohibition (${labels}) lost its negation (do not/never) in the proposed SOP.`
              : `safety-step removal: safety-critical line (${labels}) was removed without an equivalent line preserving the exact precaution.`,
          });
          continue;
        }
      }

      // Non-safety line: verify measurements & part codes aren't silently dropped without JSM supersession
      const removedMeasurements = extractTechnicalMeasurements(trimmed);
      const unreplacedMeasurements = removedMeasurements.filter(
        (m) =>
          !containsExactToken(survivingCorpus, m) &&
          !containsExactToken(incidentEvidenceCorpus, m)
      );

      const removedParts = extractPartAndCodeIdentifiers(trimmed);
      const unreplacedParts = removedParts.filter(
        (p) =>
          !containsExactIdentifier(survivingCorpus, p) &&
          !containsExactIdentifier(incidentEvidenceCorpus, p)
      );

      if (unreplacedMeasurements.length > 0 || unreplacedParts.length > 0) {
        const missingSpecs = [...unreplacedMeasurements, ...unreplacedParts];
        if (missingSpecs.some((s) => /loto/i.test(s))) {
          hasCriticalSafetyViolation = true;
        }
        auditClaims.push({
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

    // --- 2. Safety Prerequisite Ordering Check (LOTO / de-energize relative order) ---
    const origLines = diff.originalText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const propLines = diff.proposedText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (origLines.length >= 2 && propLines.length >= 2) {
      for (let oi = 0; oi < origLines.length; oi++) {
        const origSafetyLine = origLines[oi];
        if (!SAFETY_PREREQUISITE_PATTERN.test(origSafetyLine)) continue;

        const origSafetyWords = contentWordSet(origSafetyLine);
        const propSafetyIdx = propLines.findIndex(
          (pl) =>
            SAFETY_PREREQUISITE_PATTERN.test(pl) &&
            overlapRatio(origSafetyWords, contentWordSet(pl)) >= 0.45
        );
        if (propSafetyIdx < 0) continue;

        // Check if any action line that originally came AFTER this safety step now appears BEFORE it
        for (let oj = oi + 1; oj < origLines.length; oj++) {
          const origAfterLine = origLines[oj];
          if (SAFETY_PREREQUISITE_PATTERN.test(origAfterLine)) continue;
          const origAfterWords = contentWordSet(origAfterLine);
          if (origAfterWords.size < 2) continue;

          const movedBeforeIdx = propLines
            .slice(0, propSafetyIdx)
            .findIndex((pl) => overlapRatio(origAfterWords, contentWordSet(pl)) >= 0.45);

          if (movedBeforeIdx >= 0) {
            hasOrderingWarning = true;
            auditClaims.push({
              claimId: `claim-ord-${counter++}`,
              text: `[Reordered Step] "${propLines[movedBeforeIdx]}" moved BEFORE safety prerequisite "${propLines[propSafetyIdx]}"`,
              sectionHeading: diff.sectionHeading,
              citedKeys: [],
              verdict: 'UNSUPPORTED',
              matchedEvidence: `Original order: safety step at line ${oi + 1}, action step at line ${oj + 1}`,
              reasoning: `safety-step reordering: procedural step was moved ahead of safety prerequisite (LOTO/de-energize); supervisor review required.`,
            });
            break;
          }
        }
      }
    }
  }

  return { auditClaims, hasCriticalSafetyViolation, hasOrderingWarning };
}

function normalizeEngineerName(name?: string): string {
  if (!name) return '';
  return name
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Trusted-Author Evidence Extractor (Opus Tier-1 #1):
 * Technical parameter grounding ONLY trusts resolver-authored resolution notes and internal/technician
 * comments. Reporter/customer public comments and ticket descriptions are treated as untrusted reference
 * so customer typos or prompt injection cannot introduce unverified SOP specs.
 */
export function extractTrustedEvidenceText(incident: IncidentTicket): string {
  const trustedComments = incident.comments.filter(isTrustedComment);
  return [incident.resolutionNotes, ...trustedComments.map((c) => c.body)]
    .filter(Boolean)
    .join(' ');
}

function getTrustedAuthorsForSpec(
  incident: IncidentTicket,
  spec: string,
  isIdentifier: boolean
): Set<string> {
  const authors = new Set<string>();
  const matchesSpec = (text: string) => {
    const norm = normalizeSearchCorpus(text);
    return isIdentifier ? containsExactIdentifier(norm, spec) : containsExactToken(norm, spec);
  };

  if (incident.resolutionNotes && matchesSpec(incident.resolutionNotes)) {
    const assignee = normalizeEngineerName(incident.assignee);
    if (assignee && assignee !== 'unassigned') {
      authors.add(assignee);
    } else {
      authors.add(`ticket:${incident.key.toLowerCase()}`);
    }
  }

  for (const c of incident.comments) {
    if (!isTrustedComment(c)) continue;
    if (matchesSpec(c.body)) {
      const author = normalizeEngineerName(c.author);
      if (author) authors.add(author);
    }
  }

  return authors;
}

/**
 * Multi-Source Corroboration Check (Opus Tier-1 #1):
 * Any newly introduced or modified technical parameter (threshold, torque, pressure, part code,
 * firmware version, bare spec number) not already present in the original SOP must be corroborated
 * by >= 2 independent JSM tickets OR >= 2 distinct engineers. Single-source specs force WARN.
 */
function checkParameterCorroboration(params: {
  measurements: string[];
  partCodes: string[];
  bareNumbers: string[];
  originalSopCorpus: string;
  sourceIncidents: IncidentTicket[];
}): {
  status: CorroborationStatus;
  singleSourceSpecs: string[];
  minTicketCount: number;
  minEngineerCount: number;
} {
  const specsToCheck: Array<{ token: string; isIdentifier: boolean }> = [];

  for (const m of params.measurements) {
    if (!containsExactToken(params.originalSopCorpus, m)) {
      specsToCheck.push({ token: m, isIdentifier: false });
    }
  }
  for (const p of params.partCodes) {
    if (!containsExactIdentifier(params.originalSopCorpus, p)) {
      specsToCheck.push({ token: p, isIdentifier: true });
    }
  }
  for (const n of params.bareNumbers) {
    if (!containsExactToken(params.originalSopCorpus, n)) {
      specsToCheck.push({ token: n, isIdentifier: false });
    }
  }

  if (specsToCheck.length === 0) {
    return {
      status: 'NOT_APPLICABLE',
      singleSourceSpecs: [],
      minTicketCount: params.sourceIncidents.length,
      minEngineerCount: params.sourceIncidents.length,
    };
  }

  const singleSourceSpecs: string[] = [];
  let minTicketCount = Number.POSITIVE_INFINITY;
  let minEngineerCount = Number.POSITIVE_INFINITY;

  for (const spec of specsToCheck) {
    const tickets = new Set<string>();
    const engineers = new Set<string>();

    for (const inc of params.sourceIncidents) {
      const trustedCorpus = normalizeSearchCorpus(extractTrustedEvidenceText(inc));
      const matched = spec.isIdentifier
        ? containsExactIdentifier(trustedCorpus, spec.token)
        : containsExactToken(trustedCorpus, spec.token);
      if (matched) {
        tickets.add(inc.key.toUpperCase());
        for (const eng of getTrustedAuthorsForSpec(inc, spec.token, spec.isIdentifier)) {
          engineers.add(eng);
        }
      }
    }

    minTicketCount = Math.min(minTicketCount, tickets.size);
    minEngineerCount = Math.min(minEngineerCount, engineers.size);

    if (tickets.size < 2 && engineers.size < 2) {
      singleSourceSpecs.push(spec.token);
    }
  }

  return {
    status: singleSourceSpecs.length > 0 ? 'SINGLE_SOURCE' : 'CORROBORATED',
    singleSourceSpecs,
    minTicketCount: Number.isFinite(minTicketCount) ? minTicketCount : 0,
    minEngineerCount: Number.isFinite(minEngineerCount) ? minEngineerCount : 0,
  };
}

/**
 * Deterministic hybrid verifier (P0-2 + P0-3 + Safety Bypass + Trusted-Author + Multi-Source Corroboration):
 */
function verifyClaimDeterministically(
  claim: ExtractedRawClaim,
  sourceIncidents: IncidentTicket[],
  originalSopContext: string
): EvalClaim {
  // Check 0: Unconditional block on unsafe bypass/disable directives targeting safety mechanisms
  const unsafeBypass = detectsUnsafeSafetyBypass(claim.text);
  if (unsafeBypass) {
    return {
      claimId: claim.claimId,
      text: claim.text,
      sectionHeading: claim.sectionHeading,
      citedKeys: claim.citedKeys,
      verdict: 'CONTRADICTED',
      matchedEvidence: 'Blocked by Industrial Safety Policy Guardrail',
      reasoning: `Unsafe safety-bypass directive detected ("${unsafeBypass}"). Instructing technicians to bypass, skip, override, or disable safety interlocks/LOTO/guards is strictly prohibited.`,
    };
  }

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

  // Trusted-Author Evidence Rule: ONLY resolver resolutionNotes and internal/technician comments
  // are permitted to ground technical parameters, part codes, and specifications.
  const trustedEvidenceRaw = relevantIncidents
    .map((i) => `[${i.key}] ${extractTrustedEvidenceText(i)}`)
    .join('\n');

  const originalSopCorpus = normalizeSearchCorpus(originalSopContext);
  const combinedAllowedCorpus = normalizeSearchCorpus(`${trustedEvidenceRaw}\n${originalSopContext}`);
  const incidentOnlyCorpus = normalizeSearchCorpus(
    relevantIncidents
      .map((i) => `[${i.key}] ${i.summary} ${extractTrustedEvidenceText(i)}`)
      .join('\n')
  );

  // Check 1: Exact token-boundary check on all measurements, range bounds, %, in, and firmware versions
  const measurements = extractTechnicalMeasurements(claim.text);
  const ungroundedMeasurements = measurements.filter(
    (m) => !containsExactToken(combinedAllowedCorpus, m)
  );

  // Check 2: Exact identifier-boundary check on all part codes / alarm IDs
  const partCodes = extractPartAndCodeIdentifiers(claim.text);
  const ungroundedParts = partCodes.filter(
    (code) => !containsExactIdentifier(combinedAllowedCorpus, code)
  );

  // Check 3: Exact boundary check on bare >= 2-digit numbers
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
      reasoning: `Ungrounded technical parameter/part code(s) not present in trusted technician JSM resolutions: ${missing.join(', ')}. Potential LLM hallucination or untrusted customer comment injection.`,
    };
  }

  // Check 3B: Multi-Source Corroboration across full cluster (>= 2 tickets OR >= 2 distinct engineers)
  const corroboration = checkParameterCorroboration({
    measurements,
    partCodes,
    bareNumbers,
    originalSopCorpus,
    sourceIncidents,
  });

  // Check 4: Whole-word lexical grounding ratio against the trusted incident evidence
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

  const singleSourceSuffix =
    corroboration.status === 'SINGLE_SOURCE'
      ? ` [SINGLE-SOURCE] Parameter(s) (${corroboration.singleSourceSpecs.join(', ')}) verified in only ${corroboration.minTicketCount} ticket / ${corroboration.minEngineerCount} engineer — confirm against typo or prompt injection.`
      : '';

  const corroborationFields = {
    corroborationStatus: corroboration.status,
    corroboratingTicketCount: corroboration.minTicketCount,
    corroboratingEngineerCount: corroboration.minEngineerCount,
    singleSourceSpecs:
      corroboration.singleSourceSpecs.length > 0 ? corroboration.singleSourceSpecs : undefined,
  };

  if (claim.citedKeys.length === 0) {
    if (groundingRatio >= 0.45) {
      return {
        claimId: claim.claimId,
        text: claim.text,
        sectionHeading: claim.sectionHeading,
        citedKeys: [],
        verdict: 'PARTIALLY_SUPPORTED',
        matchedEvidence: snippet,
        reasoning: `Factually aligns with incident evidence (${Math.round(groundingRatio * 100)}% term match) but lacks an explicit [KEY] citation.${singleSourceSuffix}`,
        ...corroborationFields,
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
      ...corroborationFields,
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
      reasoning: `All technical parameters (${measurements.length + partCodes.length + bareNumbers.length}) verified on exact token boundaries against trusted JSM resolutions with ${Math.round(groundingRatio * 100)}% key-term grounding.${singleSourceSuffix}`,
      ...corroborationFields,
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
      reasoning: `Partial alignment (${Math.round(groundingRatio * 100)}% term overlap) with cited JSM tickets; supervisor should review wording.${singleSourceSuffix}`,
      ...corroborationFields,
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
    ...corroborationFields,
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
 * Evaluates an SOP revision draft's faithfulness & operational safety against its source JSM tickets.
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

  // Layer 1A: Deterministic Guardrail on Added/Modified Lines (Boundaries, Units, Ranges, Safety Bypass)
  const deterministicAddedClaims = rawClaims.map((claim) =>
    verifyClaimDeterministically(claim, params.sourceIncidents, originalSopContext)
  );

  // Layer 1B: Per-Line Safety Removal, Negation-Loss, and Step-Ordering Audit (P0-4)
  const { auditClaims, hasCriticalSafetyViolation, hasOrderingWarning } =
    auditRemovedSafetyAndOrdering(
      params.sectionDiffs,
      params.sourceIncidents,
      rawClaims.length + 1
    );

  let finalAddedClaims = deterministicAddedClaims;
  let modelUsed = 'deterministic-only';
  let judgeUnavailable = false;
  let judgeErrorReason: string | undefined;

  // Layer 2: Independent LLM-as-a-Judge Verification (P0-5 fail-safe + trusted-author context only)
  if (params.enableLlmJudge !== false && rawClaims.length > 0) {
    const incidentContext = params.sourceIncidents
      .map(
        (i) =>
          `[${i.key}] Summary: ${i.summary}\nTrusted Resolution (${i.assignee}): ${i.resolutionNotes}\nTrusted Internal Comments: ${i.comments.filter(isTrustedComment).map((c) => `${c.author}: ${c.body}`).join(' | ') || 'None'}`
      )
      .join('\n\n');

    const claimsPayload = rawClaims
      .map((c) => `${c.claimId} (${c.sectionHeading}): ${c.text}`)
      .join('\n');

    const callJudge = params.llmJudgeCaller ?? completeWithLlm;
    let llmJudge: LlmCompletionResult | null = null;
    try {
      llmJudge = await callJudge({
        tier: 'sonnet',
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

  const finalClaims = [...finalAddedClaims, ...auditClaims];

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

  const singleSourceSpecs = Array.from(
    new Set(
      finalAddedClaims.flatMap((c) => c.singleSourceSpecs ?? [])
    )
  );
  const corroborationWarnings = finalAddedClaims
    .filter((c) => c.corroborationStatus === 'SINGLE_SOURCE' && (c.singleSourceSpecs?.length ?? 0) > 0)
    .map(
      (c) =>
        `[SINGLE-SOURCE] ${c.sectionHeading}: parameter(s) ${c.singleSourceSpecs!.join(', ')} only appear in ${c.corroboratingTicketCount ?? 1} ticket / ${c.corroboratingEngineerCount ?? 1} engineer — verify against typo or prompt injection.`
    );

  let gateStatus: EvalGateStatus = 'PASS';
  if (hasCriticalSafetyViolation || contradictedClaims > 0 || faithfulnessScore < 70) {
    gateStatus = 'BLOCK';
  } else if (
    judgeUnavailable ||
    hasOrderingWarning ||
    singleSourceSpecs.length > 0 ||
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
    singleSourceCount: singleSourceSpecs.length,
    singleSourceSpecs,
    corroborationWarnings,
    hallucinationFlags,
    claims: finalClaims,
  };
}
