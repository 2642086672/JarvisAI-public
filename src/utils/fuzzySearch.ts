/**
 * Lightweight local fuzzy search (no third-party dependency).
 * - Case-insensitive Unicode normalization.
 * - All query terms must match somewhere in the searchable text.
 * - Match modes: exact/prefix/substring first, then ordered subsequence.
 * - Explicit aliases support mixed Chinese/English brand spelling (e.g. 小米/Xiaomi/MiMo).
 */

export interface FuzzySearchable {
  searchText: string;
}

export interface FuzzyMatch<T> {
  item: T;
  score: number;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[_./:@-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function subsequenceScore(needle: string, haystack: string): number {
  let needleIndex = 0;
  let first = -1;
  let previous = -2;
  let gaps = 0;
  for (let index = 0; index < haystack.length && needleIndex < needle.length; index += 1) {
    if (haystack[index] !== needle[needleIndex]) {
      continue;
    }
    if (first < 0) {
      first = index;
    }
    if (previous >= 0 && index > previous + 1) {
      gaps += index - previous - 1;
    }
    previous = index;
    needleIndex += 1;
  }
  if (needleIndex !== needle.length) {
    return 0;
  }
  return Math.max(1, 30 - first - gaps);
}

function termScore(term: string, fields: readonly string[]): number {
  let best = 0;
  for (const rawField of fields) {
    const field = normalizeSearchText(rawField);
    if (!field) continue;
    if (field === term) {
      best = Math.max(best, 100);
    } else if (field.startsWith(term)) {
      best = Math.max(best, 80 - Math.max(field.length - term.length, 0) * 0.05);
    } else if (field.includes(term)) {
      best = Math.max(best, 60 - Math.max(field.indexOf(term), 0) * 0.1);
    } else {
      best = Math.max(best, subsequenceScore(term, field));
    }
  }
  return best;
}

export function fuzzySearch<T>(
  items: readonly T[],
  query: string,
  fieldsOf: (item: T) => readonly string[],
): FuzzyMatch<T>[] {
  const normalized = normalizeSearchText(query);
  if (normalized.length === 0) {
    return items.map((item) => ({ item, score: 0 }));
  }
  const terms = normalized.split(' ').filter(Boolean);
  const matches: FuzzyMatch<T>[] = [];
  for (const item of items) {
    const fields = fieldsOf(item);
    let score = 0;
    let matched = true;
    for (const term of terms) {
      const value = termScore(term, fields);
      if (value <= 0) {
        matched = false;
        break;
      }
      score += value;
    }
    if (matched) {
      matches.push({ item, score });
    }
  }
  return matches.sort((left, right) => right.score - left.score);
}
