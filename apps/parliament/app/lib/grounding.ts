/**
 * Grounding check for AI summaries (issue #4): every number, date, amount and
 * named entity in a summary must appear in the source question/answer text.
 * Anything it cannot find is a failure; the caller drops the summary.
 */

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** Devanagari and Telugu digits to ASCII; commas between digits removed. */
export function normaliseDigits(text: string): string {
  return text
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0c66))
    .replace(/(?<=\d),(?=\d)/g, "");
}

const DATE = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;
const NUMBER = /\d+(?:\.\d+)?/g;
const UNIT =
  /(\d+(?:\.\d+)?)(?:\/-)?\s*(crores?|lakhs?|lacs?|million|billion|thousand|per\s?cent|%)/gi;

/** "03" -> "3", "19.50" -> "19.5": the same value written two ways matches. */
const num = (s = "") => String(Number(s));
const unit = (u = "") => {
  const w = u.toLowerCase().replace(/\s/g, "");
  if (w === "%" || w === "percent") return "%";
  if (w.startsWith("crore")) return "crore";
  if (w.startsWith("lakh") || w.startsWith("lac")) return "lakh";
  return w;
};
const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** Capitalised words that need no source: labels, and words any sentence may start with. */
const FREE = new Set(
  (
    "asked answered not the a an it its this these those that there in on of and or but " +
    "for to under as by with no yes if also all some any each both their they he she " +
    "government minister ministry member question answer i ii iii"
  ).split(" "),
);

export type Grounding = { ok: true } | { ok: false; missing: string[] };

export function checkGrounding(summary: string, source: string): Grounding {
  const src = normaliseDigits(source);
  const sum = normaliseDigits(summary);
  const missing: string[] = [];

  // Dates: dd.mm.yyyy in the summary must be a date in the source.
  const srcDates = new Set<string>();
  const srcMonths = new Set<string>();
  for (const [, d, m, y] of src.matchAll(DATE)) {
    srcDates.add(`${y}-${num(m)}-${num(d)}`);
    const month = MONTHS[Number(m) - 1];
    if (month) srcMonths.add(month);
  }
  for (const [all, d, m, y] of sum.matchAll(DATE))
    if (!srcDates.has(`${y}-${num(m)}-${num(d)}`)) missing.push(all);

  // Numbers (dates' parts count as numbers in the source, not the summary).
  const srcNums = new Set<string>();
  for (const [, d, m, y] of src.matchAll(DATE))
    for (const p of [d, m, y]) srcNums.add(num(p));
  for (const [n] of src.replace(DATE, " ").matchAll(NUMBER))
    srcNums.add(num(n));
  for (const [n] of sum.replace(DATE, " ").matchAll(NUMBER))
    if (!srcNums.has(num(n))) missing.push(n);

  // Amounts: a number with a unit must have that unit beside it in the source.
  const srcAmounts = new Set(
    [...src.matchAll(UNIT)].map(([, n, u]) => `${num(n)} ${unit(u)}`),
  );
  for (const [all, n, u] of sum.matchAll(UNIT))
    if (!srcAmounts.has(`${num(n)} ${unit(u)}`)) missing.push(all);

  // Named entities: capitalised words and acronyms. A sentence's first word is
  // checked only if it is an acronym or starts a run of capitalised words.
  // ponytail: word-level heuristic, not NER; it over-flags rather than under-flags.
  const srcWords = words(src);
  for (const m of srcMonths) srcWords.add(m);
  for (const sentence of sum.split(/(?<=[.!?:;\n])\s+/)) {
    // A token starts a word: the D of "2D" is part of "2D", not a name.
    const toks =
      sentence.match(/(?<![\p{L}\p{N}])[\p{L}][\p{L}\p{N}'’-]*/gu) ?? [];
    toks.forEach((t, i) => {
      if (!/^\p{Lu}/u.test(t)) return;
      const acronym = /^\p{Lu}{2,}$/u.test(t);
      if (i === 0 && !acronym && !/^\p{Lu}/u.test(toks[1] ?? "")) return;
      for (const w of t.toLowerCase().split(/['’-]/)) {
        if (!w || FREE.has(w) || w === "s") continue;
        if (!srcWords.has(w)) missing.push(t);
      }
    });
  }

  return missing.length
    ? { ok: false, missing: [...new Set(missing)] }
    : { ok: true };
}
