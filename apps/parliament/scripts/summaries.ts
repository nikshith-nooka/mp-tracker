/** Shared by build-data.ts and summarise.ts: the records, and the AI summaries kept beside them. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkGrounding } from "../app/lib/grounding.ts";
import type { QuestionRecord } from "../app/lib/record.ts";

const data = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../data/parliament",
);
export const SUMMARIES = join(data, "summaries.json");
export const REJECTIONS = join(data, "summary-rejections.json");

/** All records, each shard checked against the sha256 and count in questions.json. */
export function readRecords(): QuestionRecord[] {
  type Shard = { path: string; record_count: number; sha256: string };
  const index = JSON.parse(
    readFileSync(join(data, "questions.json"), "utf8"),
  ) as {
    meta: { record_count: number };
    shards: Shard[];
  };
  const records: QuestionRecord[] = [];
  for (const shard of index.shards) {
    const bytes = readFileSync(join(data, shard.path));
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (sha !== shard.sha256)
      throw new Error(`${shard.path}: sha256 ${sha} != ${shard.sha256}`);
    const rs = (
      JSON.parse(bytes.toString("utf8")) as { records: QuestionRecord[] }
    ).records;
    if (rs.length !== shard.record_count)
      throw new Error(`${shard.path}: record count`);
    records.push(...rs);
  }
  if (records.length !== index.meta.record_count)
    throw new Error("record count");
  return records;
}

/** No summary for text the record itself flags as garbled, OCR, another question's (misaligned), missing a page or a table. */
export const eligible = (r: QuestionRecord) =>
  !r.has_unreliable_text &&
  !r.has_misaligned_text &&
  !r.has_ocr_text &&
  !r.has_unextracted_page &&
  !r.has_unextracted_table;

/** Hash of exactly what the model reads; a changed record invalidates its summary. */
export const sourceHash = (r: QuestionRecord) =>
  createHash("sha256")
    .update(
      JSON.stringify([r.subject, r.ministry, r.question_text, r.answer_text]),
    )
    .digest("hex");

export type Summaries = {
  label: string;
  summaries: Record<
    string,
    {
      model: string;
      prompt_version: string;
      generated_on: string;
      source_sha256: string;
      usage: {
        prompt_tokens: number;
        completion_tokens: number;
        neurons: number;
      };
      en?: string;
      dropped?: string;
      raw?: string;
    }
  >;
};

const FORMAT = /^Asked: .+\nAnswered: .+\nNot answered: .+$/;
const MAX_WORDS = 130;

/** Why a generated summary must be dropped, or undefined if it passes. */
export function judge(text: string, r: QuestionRecord): string | undefined {
  if (!FORMAT.test(text)) return "format: not the three labelled lines";
  if (text.split(/\s+/).length > MAX_WORDS)
    return `too long: over ${MAX_WORDS} words`;
  const g = checkGrounding(
    text,
    `${r.subject}\n${r.ministry}\n${r.question_text}\n${r.answer_text}`,
  );
  return g.ok ? undefined : `ungrounded: ${g.missing.join(", ")}`;
}

/** A person read the summary against the source and found it wrong. */
export type Rejection = {
  id: string;
  source_sha256: string;
  reason: string;
  reviewed: string;
};

/** Rejected for this exact source text; a changed record may be summarised again. */
export const isRejected = (rejections: Rejection[], r: QuestionRecord) =>
  rejections.some((x) => x.id === r.id && x.source_sha256 === sourceHash(r));

/** The passing summary for a record, or undefined: flagged, dropped, rejected by review, or generated from other text. */
export function summaryFor(
  store: Summaries,
  rejections: Rejection[],
  r: QuestionRecord,
) {
  const s = store.summaries[r.id];
  if (!s?.en || !eligible(r) || s.source_sha256 !== sourceHash(r))
    return undefined;
  // Checked again here, so a hand-edited store cannot put an ungrounded summary on a page.
  if (judge(s.en, r) || isRejected(rejections, r)) return undefined;
  return { en: s.en };
}
