import type { GeneratedQuestionCandidate } from "@notearena/shared";

export interface SelectableChunk {
  id: string;
  documentId: string;
  pageNumber: number;
  content: string;
  embedding: number[] | null;
}

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Verifies that `quote` appears inside `chunkContent` via normalized substring
 * or high token overlap (>= 75%) to tolerate minor PDF whitespace/punctuation diffs.
 */
export function isSourceQuoteInChunk(
  quote: string,
  chunkContent: string,
): boolean {
  const normQuote = normalizeForMatch(quote);
  const normChunk = normalizeForMatch(chunkContent);

  if (normQuote.length < 8 || normChunk.length === 0) {
    return false;
  }

  if (normChunk.includes(normQuote)) {
    return true;
  }

  const quoteTokens = normQuote.split(" ").filter((t) => t.length > 2);
  if (quoteTokens.length === 0) {
    return false;
  }
  const chunkTokenSet = new Set(normChunk.split(" "));
  let matched = 0;
  for (const token of quoteTokens) {
    if (chunkTokenSet.has(token)) {
      matched++;
    }
  }
  return matched / quoteTokens.length >= 0.75;
}

const BANNED_OPTION_PATTERNS = [
  "all of the above",
  "none of the above",
  "all the above",
  "none the above",
];

export function validateCandidateQuestion(
  candidate: GeneratedQuestionCandidate,
  chunkContent: string,
): { valid: true } | { valid: false; reason: string } {
  if (
    !Number.isInteger(candidate.correct_index) ||
    candidate.correct_index < 0 ||
    candidate.correct_index > 3
  ) {
    return { valid: false, reason: "correct_index must be 0..3" };
  }

  const trimmedOptions = candidate.options.map((o) => o.trim());
  if (trimmedOptions.some((o) => o.length === 0)) {
    return { valid: false, reason: "all 4 options must be non-empty" };
  }

  const normalizedOptions = trimmedOptions.map((o) => o.toLowerCase());
  if (new Set(normalizedOptions).size !== 4) {
    return { valid: false, reason: "options must be unique" };
  }

  for (const opt of normalizedOptions) {
    if (BANNED_OPTION_PATTERNS.some((banned) => opt.includes(banned))) {
      return {
        valid: false,
        reason: `banned option phrase detected: "${opt}"`,
      };
    }
  }

  if (!isSourceQuoteInChunk(candidate.source_quote, chunkContent)) {
    return {
      valid: false,
      reason: "source_quote does not match the provided chunk content",
    };
  }

  return { valid: true };
}

/**
 * Selects up to `count` chunks spread evenly across pages while maximizing
 * embedding distance so questions don't cluster on one page or topic.
 */
export function selectDiverseChunks(
  chunks: SelectableChunk[],
  count: number,
): SelectableChunk[] {
  const nonEmpty = chunks.filter((c) => c.content.trim().length >= 30);
  if (nonEmpty.length <= count) {
    return nonEmpty;
  }

  // Group by (documentId, pageNumber)
  const pageBuckets = new Map<string, SelectableChunk[]>();
  for (const chunk of nonEmpty) {
    const key = `${chunk.documentId}:${chunk.pageNumber}`;
    const list = pageBuckets.get(key) ?? [];
    list.push(chunk);
    pageBuckets.set(key, list);
  }

  const sortedKeys = Array.from(pageBuckets.keys()).sort();
  const selected: SelectableChunk[] = [];
  const selectedIds = new Set<string>();

  // First pass: pick one chunk per page (evenly spaced), maximizing distance from prior picks
  const stride = Math.max(1, Math.floor(sortedKeys.length / count));
  for (let offset = 0; offset < stride && selected.length < count; offset++) {
    for (let i = offset; i < sortedKeys.length && selected.length < count; i += stride) {
      const key = sortedKeys[i];
      if (!key) continue;
      const bucket = pageBuckets.get(key) ?? [];
      const candidates = bucket.filter((c) => !selectedIds.has(c.id));
      if (candidates.length === 0) continue;

      const best = pickFarthestCandidate(candidates, selected);
      selected.push(best);
      selectedIds.add(best.id);
    }
  }

  // Second pass: if still short of count, fill from remaining chunks using farthest-first
  while (selected.length < count) {
    const remaining = nonEmpty.filter((c) => !selectedIds.has(c.id));
    if (remaining.length === 0) break;
    const best = pickFarthestCandidate(remaining, selected);
    selected.push(best);
    selectedIds.add(best.id);
  }

  return selected;
}

function pickFarthestCandidate(
  candidates: SelectableChunk[],
  alreadySelected: SelectableChunk[],
): SelectableChunk {
  const first = candidates[0];
  if (!first) {
    throw new Error("candidates must be non-empty");
  }
  if (alreadySelected.length === 0) {
    return first;
  }

  let bestChunk = first;
  let bestMinDistance = -1;

  for (const cand of candidates) {
    if (!cand.embedding) {
      continue;
    }
    let minDist = Infinity;
    for (const sel of alreadySelected) {
      if (!sel.embedding) continue;
      const dist = 1 - cosineSimilarity(cand.embedding, sel.embedding);
      if (dist < minDist) {
        minDist = dist;
      }
    }
    if (minDist !== Infinity && minDist > bestMinDistance) {
      bestMinDistance = minDist;
      bestChunk = cand;
    }
  }

  return bestChunk;
}

export function deduplicateQuestions<
  T extends { text: string; embedding: number[] },
>(items: T[], similarityThreshold = 0.88): T[] {
  const kept: T[] = [];
  for (const item of items) {
    const isDuplicate = kept.some(
      (existing) =>
        cosineSimilarity(existing.embedding, item.embedding) >=
        similarityThreshold,
    );
    if (!isDuplicate) {
      kept.push(item);
    }
  }
  return kept;
}
