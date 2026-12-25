import { readFileSync } from "node:fs";
import { join } from "node:path";

// Test fixtures come from the real data, chosen by their flags, so the tests
// keep working when the ingest (#10) regenerates data/parliament.
type Rec = {
  id: string;
  subject: string;
  question_text: string;
  answer_text: string;
  credit: string;
  members: string[];
  source: { pdf_url: string; item_pdf_url?: string };
  [flag: string]: unknown;
};
const dir = join(import.meta.dirname, "../data/parliament");
const index = JSON.parse(readFileSync(join(dir, "questions.json"), "utf8")) as {
  shards: { path: string }[];
};
export const records: Rec[] = index.shards.flatMap(
  (s) => JSON.parse(readFileSync(join(dir, s.path), "utf8")).records as Rec[],
);
const FLAGS = [
  "has_unreliable_text",
  "has_misaligned_text",
  "has_ocr_text",
  "has_unextracted_page",
  "has_unextracted_table",
];
const flagged = (r: Rec) => FLAGS.some((f) => r[f]);
const subjectCount = new Map<string, number>();
for (const r of records)
  subjectCount.set(r.subject, (subjectCount.get(r.subject) ?? 0) + 1);

/** A clean record whose subject is unique and plain words, with question text. */
export const clean = records.find(
  (r) =>
    !flagged(r) &&
    !r.split_failed &&
    r.question_text.length > 0 &&
    subjectCount.get(r.subject) === 1 &&
    /^[A-Z ]{20,}$/.test(r.subject),
)!;
export const withheld = records.find((r) => r.has_unreliable_text)!;
/** Issue #20: text that is another question's answer sheet. */
export const misaligned = records.find((r) => r.has_misaligned_text)!;
export const unverified = records.find(
  (r) => !r.has_unreliable_text && !r.has_ocr_text && r.has_unextracted_table,
)!;

// AI summaries (issue #4): a record with a stored summary a reviewer marked
// ok, a clean record with none, and one a reviewer rejected. build-data.ts
// re-checks each summary and its review hash, so the first one is shown.
const summaries = JSON.parse(
  readFileSync(join(dir, "summaries.json"), "utf8"),
) as { summaries: Record<string, { en?: string }> };
const reviews = JSON.parse(
  readFileSync(join(dir, "summary-reviews.json"), "utf8"),
) as { id: string; verdict: string }[];
const okIds = new Set(
  reviews.filter((x) => x.verdict === "ok").map((x) => x.id),
);
const rejectedIds = new Set(
  reviews.filter((x) => x.verdict === "rejected").map((x) => x.id),
);
export const summarised = records.find(
  (r) => !flagged(r) && summaries.summaries[r.id]?.en && okIds.has(r.id),
)!;
export const summaryText = summaries.summaries[summarised.id]!.en!;
export const unsummarised = records.find(
  (r) => !flagged(r) && !summaries.summaries[r.id],
)!;
export const rejected = records.find(
  (r) => rejectedIds.has(r.id) && summaries.summaries[r.id]?.en,
)!;
