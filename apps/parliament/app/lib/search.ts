import type { Catalog } from "./catalog.ts";
import { type KindCode, type TextStatus, tokens } from "./record.ts";

export const PAGE_SIZE = 20;
export const MAX_QUERY = 200;
/** A short word matches every indexed word it begins ("rail" finds "railways"). */
const PREFIX_MIN = 3;
// ponytail: caps how many indexed words one prefix expands to; a trie if that bites.
const PREFIX_MAX = 300;

export type Question = {
  index: number;
  id: string;
  date: string;
  kind: KindCode;
  number: string;
  ministry: { slug: string; name: string };
  members: { slug: string; name: string }[];
  subject: string;
  status: TextStatus;
};

export type Filters = {
  q: string;
  ministry: string;
  member: string;
  kind: string;
  date: string;
};

export type Index = Catalog & {
  questions: Question[];
  vocab: string[];
  bySlug: { ministry: Map<string, number>; member: Map<string, number> };
};

/** Done once when the Worker starts, not per request. */
export function openIndex(c: Catalog): Index {
  const questions = c.rows.map(
    ([id, d, kind, number, m, mem, subject, status], index): Question => ({
      index,
      id,
      date: c.dates[d]!,
      kind,
      number,
      ministry: c.ministries[m]!,
      members: mem.map((i) => c.members[i]!),
      subject,
      status,
    }),
  );
  return {
    ...c,
    questions,
    vocab: Object.keys(c.words).sort(),
    bySlug: {
      ministry: new Map(c.ministries.map((m, i) => [m.slug, i])),
      member: new Map(c.members.map((m, i) => [m.slug, i])),
    },
  };
}

function decode(deltas: number[]): number[] {
  let v = 0;
  return deltas.map((d) => (v += d));
}

/** Row indexes holding the word, or a word it begins. */
function rowsFor(ix: Index, word: string): Set<number> {
  const out = new Set<number>();
  const exact = ix.words[word];
  if (exact) for (const i of decode(exact)) out.add(i);
  if (word.length < PREFIX_MIN) return out;
  // Binary search to the first word >= `word`, then walk the prefix range.
  let lo = 0;
  let hi = ix.vocab.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ix.vocab[mid]! < word) lo = mid + 1;
    else hi = mid;
  }
  for (let k = lo, n = 0; k < ix.vocab.length && n < PREFIX_MAX; k++, n++) {
    const w = ix.vocab[k]!;
    if (!w.startsWith(word)) break;
    if (w !== word) for (const i of decode(ix.words[w]!)) out.add(i);
  }
  return out;
}

export type SearchResult = {
  total: number;
  page: number;
  pages: number;
  questions: Question[];
  /** Query words left out because nearly every question has them. */
  ignored: string[];
  /** The query had words, but all of them were too common to search on. */
  onlyCommon: boolean;
};

export function search(ix: Index, f: Filters, page = 1): SearchResult {
  const words = [...new Set(tokens(f.q.slice(0, MAX_QUERY)))];
  const common = new Set(ix.common);
  const ignored = words.filter((w) => common.has(w));
  const used = words.filter((w) => !common.has(w));

  let hits: Question[];
  if (used.length) {
    // Every word must match (AND); start from the rarest.
    const sets = used
      .map((w) => rowsFor(ix, w))
      .sort((a, b) => a.size - b.size);
    const [first, ...rest] = sets;
    hits = [...first!]
      .filter((i) => rest.every((s) => s.has(i)))
      .sort((a, b) => a - b)
      .map((i) => ix.questions[i]!);
  } else {
    hits = words.length ? [] : ix.questions;
  }
  hits = hits.filter(
    (q) =>
      (!f.ministry || q.ministry.slug === f.ministry) &&
      (!f.member || q.members.some((m) => m.slug === f.member)) &&
      (!f.kind || q.kind === f.kind) &&
      (!f.date || q.date === f.date),
  );
  const pages = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return {
    total: hits.length,
    page: p,
    pages,
    questions: hits.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE),
    ignored,
    onlyCommon: words.length > 0 && used.length === 0,
  };
}

/** Descriptive counts for a member or ministry page. Keys keep a fixed order, never by size. */
export function countBy<K extends string>(
  qs: Question[],
  key: (q: Question) => K,
): Map<K, number> {
  const m = new Map<K, number>();
  for (const q of qs) m.set(key(q), (m.get(key(q)) ?? 0) + 1);
  return m;
}
