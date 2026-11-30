import type { Farmer } from './types';

export type FarmerMatchResult =
  | { status: 'matched'; farmer: Farmer; score: number }
  | { status: 'ambiguous'; candidates: Farmer[]; score: number }
  | { status: 'unmatched' };

const STOP_WORDS = new Set([
  'liters',
  'liter',
  'fat',
  'milk',
  'balance',
  'advance',
  'paid',
  'due',
  'rupees',
  'rs',
  'inr',
  'wrong',
  'entry',
  'make',
  'it',
  'change',
  'to',
  'update',
  'cancel',
  'last',
  'close',
  'shift',
  'for',
  'and',
  'the',
  'of',
  'give',
  'gave',
  'add',
  'note',
  'total',
  'check',
  'how',
  'much',
  'today',
  'టోటల్',
  'మొత్తం',
  'ఎంత',
  'टोटल',
  'कुल',
  'कितना',
]);

const NON_NAME_PLACEHOLDERS = new Set([
  'unknown',
  'someone',
  'anyone',
  'nobody',
  'bring',
  'move',
  'steel',
  'can',
  'over',
  'here',
  'there',
  'please',
  'aside',
  'point',
  'points',
  'పాయింట్',
  'పాయింట్లు',
  'ల',
  'అండ్',
  'నోట్',
]);

function toDisplayCase(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Extracts a new farmer name from spoken text when auto-registering names
 * not yet in the pre-loaded roster (e.g. "Suresh 200 balance").
 */
export function extractAutoFarmerName(normalizedText: string): string | null {
  const cleaned = normalizeNameText(normalizedText);
  if (!cleaned) return null;
  const words = cleaned
    .split(' ')
    .filter((w) => w && !STOP_WORDS.has(w) && !NON_NAME_PLACEHOLDERS.has(w));
  if (words.length === 0 || words.length > 3) return null;
  const joined = words.join(' ');
  if (joined.length < 2) return null;
  return toDisplayCase(joined);
}

function normalizeNameText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(/[^\p{L}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

function extractCandidatePhrases(normalizedText: string): string[] {
  const cleaned = normalizeNameText(normalizedText);
  if (!cleaned) return [];
  const words = cleaned.split(' ').filter((w) => w && !STOP_WORDS.has(w));
  if (words.length === 0) return [];

  const phrases = new Set<string>();
  // Full remaining phrase and 1-2 word n-grams (farmer names are usually 1-2 words)
  phrases.add(words.join(' '));
  for (let i = 0; i < words.length; i += 1) {
    phrases.add(words[i]);
    if (i + 1 < words.length) {
      phrases.add(`${words[i]} ${words[i + 1]}`);
    }
  }
  return Array.from(phrases);
}

function scoreFarmerAgainstPhrases(farmer: Farmer, phrases: string[]): number {
  const targets = [
    farmer.name,
    farmer.teluguName,
    farmer.hindiName,
    ...farmer.aliases,
  ]
    .map((t) => normalizeNameText(t))
    .filter(Boolean);

  let best = 0;

  for (const phrase of phrases) {
    for (const target of targets) {
      if (phrase === target) return 1.0;

      // Exact prefix / word match on multi-word names (e.g. "rama" vs "rama rao" or "ramaiah")
      const phraseCompact = phrase.replace(/\s+/g, '');
      const targetCompact = target.replace(/\s+/g, '');
      if (phraseCompact === targetCompact) return 0.98;

      if (phraseCompact.length >= 4 && targetCompact.startsWith(phraseCompact)) {
        const prefixScore = 0.8 + 0.15 * (phraseCompact.length / targetCompact.length);
        if (prefixScore > best) best = prefixScore;
      }

      const sim = similarity(phraseCompact, targetCompact);
      if (sim > best) best = sim;
    }
  }

  return best;
}

/**
 * Matches spoken text against the pre-loaded village farmer roster.
 * Uses normalized edit similarity across English, Telugu script, Hindi Devanagari, and aliases.
 */
export function matchFarmerFromRoster(normalizedText: string, roster: Farmer[]): FarmerMatchResult {
  const phrases = extractCandidatePhrases(normalizedText);
  if (phrases.length === 0) {
    return { status: 'unmatched' };
  }

  const scored = roster
    .map((farmer) => ({
      farmer,
      score: scoreFarmerAgainstPhrases(farmer, phrases),
    }))
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top || top.score < 0.62) {
    return { status: 'unmatched' };
  }

  const runnerUp = scored[1];
  // If two farmers are very close in score and top is not a near-exact match, prompt for disambiguation
  if (runnerUp && top.score < 0.94 && top.score - runnerUp.score < 0.08 && runnerUp.score >= 0.62) {
    return {
      status: 'ambiguous',
      candidates: [top.farmer, runnerUp.farmer],
      score: top.score,
    };
  }

  return {
    status: 'matched',
    farmer: top.farmer,
    score: top.score,
  };
}
