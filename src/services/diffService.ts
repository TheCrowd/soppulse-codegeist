import type { DiffLine, SectionDiff } from '../types/domain';

const CITATION_REGEX = /\[([A-Z][A-Z0-9]+-\d+)\]/g;

/**
 * Extracts unique Jira/JSM issue keys cited in brackets, e.g., [OPS-101].
 */
export function extractCitations(text: string): string[] {
  const keys = new Set<string>();
  let match: RegExpExecArray | null;
  const regex = new RegExp(CITATION_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    keys.add(match[1]);
  }
  return Array.from(keys);
}

/**
 * Splits a section body into readable logical lines (sentences / steps / paragraphs)
 * so diffs are clear and scannable for ops supervisors.
 */
export function normalizeToDiffLines(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Computes a deterministic LCS-based line diff between original and proposed section text.
 */
export function computeLineDiff(originalText: string, proposedText: string): DiffLine[] {
  const a = normalizeToDiffLines(originalText);
  const b = normalizeToDiffLines(proposedText);
  const m = a.length;
  const n = b.length;

  // Build LCS DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'context',
        oldLineNumber: oldLine++,
        newLineNumber: newLine++,
        content: a[i],
        citedKeys: extractCitations(a[i]),
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: 'removed',
        oldLineNumber: oldLine++,
        content: a[i],
        citedKeys: extractCitations(a[i]),
      });
      i++;
    } else {
      lines.push({
        type: 'added',
        newLineNumber: newLine++,
        content: b[j],
        citedKeys: extractCitations(b[j]),
      });
      j++;
    }
  }

  while (i < m) {
    lines.push({
      type: 'removed',
      oldLineNumber: oldLine++,
      content: a[i],
      citedKeys: extractCitations(a[i]),
    });
    i++;
  }

  while (j < n) {
    lines.push({
      type: 'added',
      newLineNumber: newLine++,
      content: b[j],
      citedKeys: extractCitations(b[j]),
    });
    j++;
  }

  return lines;
}

export function computeSectionDiff(
  sectionHeading: string,
  originalText: string,
  proposedText: string
): SectionDiff {
  const lines = computeLineDiff(originalText, proposedText);
  const addedCount = lines.filter((l) => l.type === 'added').length;
  const removedCount = lines.filter((l) => l.type === 'removed').length;

  return {
    sectionHeading,
    hasChanges: addedCount > 0 || removedCount > 0,
    originalText,
    proposedText,
    addedCount,
    removedCount,
    lines,
  };
}
