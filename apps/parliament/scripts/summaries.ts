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
export const REVIEWS = join(data, "summary-reviews.json");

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

/** mulberry32: a fixed seed gives the same sample on every machine. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** n records spread over dates and ministries: at most ceil(n/dates) per date, new ministries first. */
export function sample(records: QuestionRecord[], n: number, seed: number) {
  const rand = rng(seed);
  const pool = [...records].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const perDate = Math.ceil(n / new Set(pool.map((r) => r.date)).size);
  const picked: QuestionRecord[] = [];
  const dates = new Map<string, number>();
  const ministries = new Set<string>();
  for (const fresh of [true, false])
    for (const r of pool) {
      if (picked.length === n) break;
      if (picked.includes(r) || (dates.get(r.date) ?? 0) >= perDate) continue;
      if (fresh && ministries.has(r.ministry)) continue;
      picked.push(r);
      dates.set(r.date, (dates.get(r.date) ?? 0) + 1);
      ministries.add(r.ministry);
    }
  return picked;
}

export const squash = (s: string) =>
  s
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

/**
 * The question's lettered parts, "(a) ..." or "a) ...", in order; the whole
 * question if it has none. Letters are found in sequence, so a marker run into
 * the text ("(c)the") or doubled ("(a)a)") still splits, and a repeated letter
 * stays inside its part.
 */
export function questionParts(question: string): string[] {
  const body = question
    .split(/be pleased to state\s*:?-?/i)
    .pop()!
    .replace(/\s+/g, " ");
  const at: number[] = [];
  const ends: number[] = [];
  for (let c = 97; ; c++) {
    const marker = new RegExp(
      `(?:^|[\\s(])\\(?${String.fromCharCode(c)}\\)`,
      "g",
    );
    marker.lastIndex = ends.at(-1) ?? 0;
    const m = marker.exec(body);
    if (!m) break;
    at.push(m.index);
    ends.push(m.index + m[0].length);
  }
  if (!at.length) return [body.trim()];
  return ends.map((end, i) =>
    body
      .slice(end, at[i + 1])
      .replace(new RegExp(`^${String.fromCharCode(97 + i)}\\)`), "")
      .trim(),
  );
}

const VERDICT =
  /^\(([a-z])\)\s*(answered|does not arise|partly|missing)\b[\s:,.|-]*(.*)$/i;

/**
 * The three lines from the model's reply: "Asked:", "Answered:", then one
 * "(a) answered|does not arise|partly|missing: what is not given" line per question part. "Not answered"
 * is built here from those verdicts, so it lists exactly the parts judged
 * unanswered. Undefined if the reply does not have one verdict per part, in order.
 */
export function compose(reply: string, parts: string[]): string | undefined {
  const lines = reply
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const asked = lines.find((l) => l.startsWith("Asked: "));
  const answered = lines.find((l) => l.startsWith("Answered: "));
  const verdicts = lines.flatMap((l) => {
    const m = VERDICT.exec(l);
    return m ? [m] : [];
  });
  if (!asked || !answered || verdicts.length !== parts.length) return undefined;
  const gaps: string[] = [];
  for (const [i, [, letter, verdict, gap]] of verdicts.entries()) {
    if (letter!.toLowerCase() !== String.fromCharCode(97 + i)) return undefined;
    if (/^(answered|does not arise)$/i.test(verdict!)) continue;
    // No reason given: the part's own first words say what went unanswered.
    const what =
      gap!.replace(/[.;\s]+$/, "") ||
      parts[i]!.split(" ")
        .slice(0, 8)
        .join(" ")
        .replace(/[,;:.?]+$/, "") + "…";
    gaps.push(
      `(${letter}) ${verdict!.toLowerCase() === "partly" ? "only partly: " : ""}${what}`,
    );
  }
  return `${asked}\n${answered}\nNot answered: ${gaps.length ? gaps.join("; ") + "." : "Nothing obvious."}`;
}

export const PROMPT_VERSION = "en-v4";
export const PROMPT = `You summarise one question asked in India's Rajya Sabha and the government's written answer, for a general reader.
The question's parts are lettered (a), (b), ... Reply with these lines and nothing else, no blank lines:
Asked: <one sentence, at most 30 words, in your own plain words: what the member wanted to know>
Answered: <one or two sentences, at most 50 words in all: the main facts the answer gives>
then one line per question part, in order, each one of:
(a) answered
(b) missing: <at most 8 words naming what the part asked for that the answer does not give, e.g. "the funds allocated">
(c) partly: <at most 8 words naming the piece that is not given, e.g. "the state-wise figures">
(d) does not arise

How to judge each part:
- answered: the answer gives what the part asks for: the figures, details, list or reason asked, or a clear yes or no. A reply of "no", "not received", "no such proposal" or "data is not maintained" answers a "whether" part.
- does not arise: the part begins "if so", "if not" or "if yes" and the answer to the earlier part makes it not apply, for example "if so, the details" after the answer says no such proposal was received.
- partly: the answer gives some of what the part asks but not all, for example national figures when a state's are asked, or no amounts when amounts are asked.
- missing: the answer does not give it. Describing schemes or general efforts in the same area does not answer a part that asks for a number, a plan, a date, a reason, or whether something will be done.
After "missing:" or "partly:" name only what is absent, never what the answer did say.
Read the whole answer first; a joint reply "(a) to (d)" may answer some parts and not others.

Rules for Asked and Answered: use only facts in the text. Copy each number together with the words it counts and its qualifier exactly as the text has them ("about 1,45,000 publications", "7 parks in all, 1 in Telangana"); never move a number onto another noun, place or year. Do not add names, numbers, dates, places or schemes that are not in the text. Do not say something is planned, done or approved unless the answer says so. Do not give opinions. Do not copy the question word for word or start with "Will the Minister".`;

/** The chat messages for one record: the question as lettered parts (no headers), then the answer. */
export function messagesFor(r: QuestionRecord) {
  const parts = questionParts(r.question_text);
  const asked = parts.map((p, i) => `(${String.fromCharCode(97 + i)}) ${p}`);
  return [
    { role: "system", content: PROMPT },
    {
      role: "user",
      content: `Subject: ${r.subject}\nMinistry: ${r.ministry}\n\nQUESTION PARTS:\n${asked.join("\n")}\n\nANSWER:\n${squash(r.answer_text)}\n\nNow reply: "Asked:", "Answered:", then ${parts.length === 1 ? "the line for (a)" : `one line for each of (a) to (${String.fromCharCode(96 + parts.length)})`}.`,
    },
  ];
}

/**
 * A person read the summary against the source. Only "ok" puts a summary on a
 * page; summarise.ts never writes this file, scripts/review.ts appends to it.
 */
export type Review = {
  id: string;
  source_sha256: string;
  verdict: "ok" | "rejected";
  reason?: string;
  rubric: string;
  reviewed_on: string;
};

/** The latest verdict for this exact source text, or undefined if nobody reviewed it. */
export const verdictFor = (reviews: Review[], r: QuestionRecord) =>
  reviews
    .filter((x) => x.id === r.id && x.source_sha256 === sourceHash(r))
    .at(-1)?.verdict;

/** Rejected for this exact source text; a changed record may be summarised again. */
export const isRejected = (reviews: Review[], r: QuestionRecord) =>
  verdictFor(reviews, r) === "rejected";

/** The passing summary for a record, or undefined: flagged, dropped, not reviewed ok, or generated from other text. */
export function summaryFor(
  store: Summaries,
  reviews: Review[],
  r: QuestionRecord,
) {
  const s = store.summaries[r.id];
  if (!s?.en || !eligible(r) || s.source_sha256 !== sourceHash(r))
    return undefined;
  // Checked again here, so a hand-edited store cannot put an ungrounded summary on a page.
  if (judge(s.en, r) || verdictFor(reviews, r) !== "ok") return undefined;
  return { en: s.en };
}
