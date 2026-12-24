import { describe, expect, test } from "vitest";
import { buildCatalog } from "./catalog.ts";
import type { QuestionRecord } from "./record.ts";
import { countBy, openIndex, PAGE_SIZE, search } from "./search.ts";

let n = 0;
function rec(p: Partial<QuestionRecord>): QuestionRecord {
  n += 1;
  return {
    id: `RS-267-U${n}`,
    house: "RS",
    session: 267,
    date: "2025-02-03",
    kind: "unstarred",
    answer_type: "written",
    number: String(n),
    ministry: "COAL",
    subject: "SUBJECT",
    members: ["SHRI A. B. MEMBER"],
    answered_by: "SHRI MINISTER",
    question_text: "Will the Minister be pleased to state",
    answer_text: "Answer",
    source: {
      pdf_url: "https://example.invalid/a.pdf",
      pdf_sha256: "0",
      vol_or_session: 267,
      no: 1,
      pages: [1, 2],
      report_date: "2025-02-03",
    },
    credit: "Reproduced from ...",
    ...p,
  };
}

const records = [
  rec({
    subject: "RAILWAY SAFETY",
    question_text: "Kavach on railways",
    members: ["SHRI R. DHARMAR"],
  }),
  rec({
    subject: "COAL MINES",
    ministry: "COAL",
    members: ["Shri. R. Dharmar", "(OIH)"],
  }),
  rec({
    subject: "RAIL COACHES",
    date: "2025-04-04",
    ministry: "RAILWAYS",
    kind: "starred",
    number: "5",
  }),
  rec({
    subject: "ORAL ONE",
    kind: "starred",
    answer_type: "oral",
    number: "7",
    has_unreliable_text: true,
  }),
  ...Array.from({ length: 30 }, (_, i) => rec({ subject: `FILLER ${i}` })),
];
const ix = openIndex(buildCatalog(records));
const none = { q: "", ministry: "", member: "", kind: "", date: "" };
const subjects = (r: ReturnType<typeof search>) =>
  r.questions.map((q) => q.subject);

describe("catalog", () => {
  test("rows: newest date first, then oral, starred, unstarred, then number", () => {
    expect(ix.questions.slice(0, 3).map((q) => q.subject)).toEqual([
      "RAIL COACHES",
      "ORAL ONE",
      "RAILWAY SAFETY",
    ]);
  });
  test("members: spellings joined, non-names left out", () => {
    const d = ix.members.find((m) => m.slug === "r-dharmar")!;
    expect(d.variants.sort()).toEqual(["SHRI R. DHARMAR", "Shri. R. Dharmar"]);
    expect(ix.members.some((m) => m.name.includes("OIH"))).toBe(false);
  });
  test("members: grouped by member_ids where the alias table has them", () => {
    const c = buildCatalog([
      rec({ members: ["SHRI R. DIIARMAR"], member_ids: [[2537]] }),
      rec({ members: ["SHRI R. DHARMAR"], member_ids: [[2537]] }),
      rec({ members: ["SHRI R. DHARMAR"], member_ids: [[2537]] }),
      rec({
        members: ["SHRI A. ONE SHRI B. TWO", "BALBIR SINGH"],
        member_ids: [[1, 2], []],
      }),
      rec({ members: ["SHRI A. ONE"], member_ids: [[1]] }),
      rec({ members: ["SHRI B. TWO"], member_ids: [[2]] }),
    ]);
    const by = (slug: string) => c.members.find((m) => m.slug === slug)!;
    expect(by("r-dharmar").variants).toEqual([
      "SHRI R. DHARMAR",
      "SHRI R. DIIARMAR",
    ]);
    // A line naming two members counts for both, but names neither page.
    expect(by("a-one").variants).toEqual(["SHRI A. ONE"]);
    const i = c.members.indexOf(by("b-two"));
    expect(c.rows.filter((r) => r[5].includes(i))).toHaveLength(2);
    // Unmatched spellings that look like names keep their own page.
    expect(by("balbir-singh").variants).toEqual(["BALBIR SINGH"]);
  });
  test("text status comes from the flags", () => {
    expect(ix.questions.find((q) => q.subject === "ORAL ONE")!.status).toBe(
      "withheld",
    );
  });
  test("words in most questions are not indexed", () => {
    expect(ix.common).toContain("pleased");
    expect(ix.words["pleased"]).toBeUndefined();
  });
  test("duplicate ids are refused", () => {
    expect(() => buildCatalog([records[0]!, records[0]!])).toThrow(/duplicate/);
  });
});

describe("search", () => {
  test("all words must match, in subject or question text", () => {
    expect(subjects(search(ix, { ...none, q: "railway kavach" }))).toEqual([
      "RAILWAY SAFETY",
    ]);
    expect(search(ix, { ...none, q: "kavach coaches" }).total).toBe(0);
  });
  test("a word matches the words it begins", () => {
    expect(subjects(search(ix, { ...none, q: "rail" }))).toEqual([
      "RAIL COACHES",
      "RAILWAY SAFETY",
    ]);
  });
  test("member names and ministries are searchable", () => {
    expect(search(ix, { ...none, q: "dharmar" }).total).toBe(2);
  });
  test("filters", () => {
    expect(subjects(search(ix, { ...none, ministry: "railways" }))).toEqual([
      "RAIL COACHES",
    ]);
    expect(subjects(search(ix, { ...none, kind: "oral" }))).toEqual([
      "ORAL ONE",
    ]);
    expect(search(ix, { ...none, kind: "starred" }).total).toBe(1);
    expect(search(ix, { ...none, date: "2025-04-04" }).total).toBe(1);
    expect(search(ix, { ...none, member: "r-dharmar" }).total).toBe(2);
    expect(search(ix, { ...none, member: "nobody" }).total).toBe(0);
  });
  test("only common words: no results, and says so", () => {
    const r = search(ix, { ...none, q: "pleased state" });
    expect(r.onlyCommon).toBe(true);
    expect(r.total).toBe(0);
  });
  test("common words are ignored next to rarer ones", () => {
    const r = search(ix, { ...none, q: "pleased railway" });
    expect(r.ignored).toEqual(["pleased"]);
    expect(r.total).toBe(2); // RAILWAY SAFETY, and RAIL COACHES of the Ministry of RAILWAYS
  });
  test("pages", () => {
    const all = search(ix, none, 99);
    expect(all.total).toBe(records.length);
    expect(all.page).toBe(all.pages);
    expect(search(ix, none, 1).questions).toHaveLength(PAGE_SIZE);
    expect(search(ix, none, -3).page).toBe(1);
  });
  test("countBy keeps first-seen order, not size order", () => {
    const c = countBy(ix.questions, (q) => q.ministry.slug);
    expect([...c.keys()]).toEqual(["railways", "coal"]);
  });
});
