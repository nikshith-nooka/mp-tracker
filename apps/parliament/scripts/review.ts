/**
 * Record a person's verdict on one stored AI summary, after reading it against
 * the official text. Appends to data/parliament/summary-reviews.json, keyed to
 * the record's current source hash; the latest verdict for that hash wins.
 *
 *   npm run review -w @mp-tracker/parliament -- RS-267-U1 ok --rubric strict-v1
 *   npm run review -w @mp-tracker/parliament -- RS-267-U1 rejected --rubric strict-v1 --reason "misses (b)"
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  readRecords,
  REVIEWS,
  sourceHash,
  SUMMARIES,
  type Review,
  type Summaries,
} from "./summaries.ts";

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    rubric: { type: "string" },
    reason: { type: "string" },
  },
});
const [id, verdict] = positionals;
if (!id || (verdict !== "ok" && verdict !== "rejected") || !opts.rubric)
  throw new Error(
    "usage: review <id> ok|rejected --rubric <name> [--reason <text>]",
  );
if (verdict === "rejected" && !opts.reason)
  throw new Error("a rejection needs --reason");

const r = readRecords().find((x) => x.id === id);
if (!r) throw new Error(`no record ${id}`);
const store = JSON.parse(readFileSync(SUMMARIES, "utf8")) as Summaries;
const hash = sourceHash(r);
const s = store.summaries[id];
// An "ok" must be about the exact text a person read: a stored summary of this source.
if (verdict === "ok" && (!s?.en || s.source_sha256 !== hash))
  throw new Error(
    `${id}: no passing summary of the current source text to approve`,
  );

const reviews = JSON.parse(readFileSync(REVIEWS, "utf8")) as Review[];
reviews.push({
  id,
  source_sha256: hash,
  verdict,
  ...(opts.reason ? { reason: opts.reason } : {}),
  rubric: opts.rubric,
  reviewed_on: new Date().toISOString().slice(0, 10),
});
writeFileSync(REVIEWS, JSON.stringify(reviews, null, 1) + "\n");
console.log(`${id}: ${verdict} (${opts.rubric})`);
