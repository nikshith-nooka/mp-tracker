import {
  kindCode,
  type KindCode,
  looksLikeName,
  memberKey,
  memberSlug,
  type QuestionRecord,
  slugify,
  textStatus,
  type TextStatus,
  tokens,
} from "./record.ts";

/**
 * The compact index the Worker holds: metadata of every question plus an
 * inverted word index, built from data/parliament by scripts/build-data.ts.
 * Question and answer text stay out of it; each question page reads its
 * record from a static asset.
 */
export type Catalog = {
  session: number;
  dates: string[];
  ministries: { slug: string; name: string }[];
  members: { slug: string; name: string; variants: string[] }[];
  /** In display order: newest date first, then oral, starred, unstarred, then number. */
  rows: Row[];
  /** Words in so many questions that they don't narrow a search; not indexed. */
  common: string[];
  /** word -> row indexes, delta-coded (each value is the gap from the previous one). */
  words: Record<string, number[]>;
};

/** [id, date index, kind, number, ministry index, member indexes, subject, text status] */
export type Row = [
  string,
  number,
  KindCode,
  string,
  number,
  number[],
  string,
  TextStatus,
];

const KIND_ORDER: KindCode[] = ["oral", "starred", "unstarred"];

/** Words in more than this share of questions are left out of the index. */
const COMMON_SHARE = 1 / 3;

export function buildCatalog(records: QuestionRecord[]): Catalog {
  const sorted = [...records].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      KIND_ORDER.indexOf(kindCode(a)) - KIND_ORDER.indexOf(kindCode(b)) ||
      Number(a.number) - Number(b.number) ||
      a.id.localeCompare(b.id),
  );
  const ids = new Set<string>();
  for (const r of sorted) {
    if (ids.has(r.id)) throw new Error(`duplicate id ${r.id}`);
    ids.add(r.id);
  }

  const dates = [...new Set(sorted.map((r) => r.date))].sort();
  const ministryNames = [...new Set(sorted.map((r) => r.ministry))].sort();
  const ministries = ministryNames.map((name) => ({
    slug: slugify(name),
    name,
  }));
  if (new Set(ministries.map((m) => m.slug)).size !== ministries.length)
    throw new Error("two ministries share a slug");

  // Member: grouped by the official member number from the reviewed alias
  // table (`member_ids`, issue #12); a spelling it leaves unmatched falls back
  // to its letters. The spelling printed most often names the page; all are kept.
  const groups = (r: QuestionRecord, j: number): string[] => {
    const ids = r.member_ids?.[j];
    if (ids?.length) return ids.map((id) => `#${id}`);
    const name = r.members[j]!;
    return looksLikeName(name) ? [memberKey(name)] : [];
  };
  const spellings = new Map<string, Map<string, number>>();
  const glued = new Map<string, string>();
  for (const r of sorted)
    r.members.forEach((name, j) => {
      const keys = groups(r, j);
      for (const key of keys) {
        const m = spellings.get(key) ?? new Map<string, number>();
        // A line printing several names belongs to each of them but names none.
        if (keys.length === 1) m.set(name, (m.get(name) ?? 0) + 1);
        spellings.set(key, m);
      }
    });
  // Extraction sometimes glues the honorific on ("SHRIRAGHAV CHADHA"): join
  // such a key to the unglued one when that member exists.
  for (const key of [...spellings.keys()]) {
    const bare = key.replace(/^(shri|smt|dr)/, "");
    const into = bare !== key ? spellings.get(bare) : undefined;
    if (!into) continue;
    for (const [name, n] of spellings.get(key)!)
      into.set(name, (into.get(name) ?? 0) + n);
    spellings.delete(key);
    glued.set(key, bare);
  }
  const keys = [...spellings.keys()];
  const members = keys
    .map((key) => {
      const variants = [...spellings.get(key)!].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      );
      if (!variants.length)
        throw new Error(`member ${key}: no spelling of its own`);
      const name = variants[0]![0];
      return {
        key,
        slug: memberSlug(name),
        name,
        variants: variants.map((v) => v[0]),
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (new Set(members.map((m) => m.slug)).size !== members.length)
    throw new Error("two members share a slug");
  const memberIndex = new Map(members.map((m, i) => [m.key, i]));
  for (const [from, to] of glued) memberIndex.set(from, memberIndex.get(to)!);

  const rows: Row[] = sorted.map((r) => [
    r.id,
    dates.indexOf(r.date),
    kindCode(r),
    r.number,
    ministryNames.indexOf(r.ministry),
    [
      ...new Set(
        r.members.flatMap((_, j) =>
          groups(r, j).map((key) => memberIndex.get(key)!),
        ),
      ),
    ],
    r.subject,
    textStatus(r),
  ]);

  const postings = new Map<string, number[]>();
  sorted.forEach((r, i) => {
    // The question text is searched even where it is withheld from display:
    // a match only leads to the page, which then shows the PDF instead. Not
    // where it is another question's sheet (issue #20): that would match the
    // wrong question.
    const text = [
      r.subject,
      r.ministry,
      ...r.members,
      r.has_misaligned_text ? "" : r.question_text,
    ].join(" ");
    for (const w of new Set(tokens(text))) {
      const list = postings.get(w) ?? [];
      list.push(i);
      postings.set(w, list);
    }
  });
  const common: string[] = [];
  const words: Record<string, number[]> = {};
  for (const w of [...postings.keys()].sort()) {
    const list = postings.get(w)!;
    if (list.length > sorted.length * COMMON_SHARE) {
      common.push(w);
      continue;
    }
    words[w] = list.map((v, j) => (j ? v - list[j - 1]! : v));
  }

  return {
    session: sorted[0]?.session ?? 0,
    dates,
    ministries,
    members: members.map(({ slug, name, variants }) => ({
      slug,
      name,
      variants,
    })),
    rows,
    common,
    words,
  };
}
