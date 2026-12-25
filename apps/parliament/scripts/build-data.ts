/**
 * Build step: data/parliament -> the Worker's compact index and one static
 * JSON file per question. Reads the data, never changes it.
 *   app/generated/catalog.json   imported by the Worker (metadata + word index)
 *   public/records/<id>.json     the full record, byte-for-byte values, served as a static asset,
 *                                plus `summary` from data/parliament/summaries.json when one passed
 *                                and summary-reviews.json marks it ok
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalog } from "../app/lib/catalog.ts";
import {
  readRecords,
  REVIEWS,
  SUMMARIES,
  summaryFor,
  type Review,
  type Summaries,
} from "./summaries.ts";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");

// AI summaries (issue #4) are kept apart from the ingested data, which stays
// byte for byte; only a summary that passed its checks and a person's "ok"
// review of this exact source text reaches a record.
const store = JSON.parse(readFileSync(SUMMARIES, "utf8")) as Summaries;
const reviews = JSON.parse(readFileSync(REVIEWS, "utf8")) as Review[];
const records = readRecords().map((r) => {
  const summary = summaryFor(store, reviews, r);
  return summary ? { ...r, summary } : r;
});

const catalog = buildCatalog(records);
mkdirSync(join(app, "app/generated"), { recursive: true });
writeFileSync(join(app, "app/generated/catalog.json"), JSON.stringify(catalog));

const out = join(app, "public/records");
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const r of records) {
  if (!/^[A-Za-z0-9-]+$/.test(r.id)) throw new Error(`unsafe id ${r.id}`);
  writeFileSync(join(out, `${r.id}.json`), JSON.stringify(r));
}
console.log(
  `parliament data: ${records.length} records, ${catalog.members.length} members, ` +
    `${catalog.ministries.length} ministries, ${Object.keys(catalog.words).length} words indexed, ` +
    `${records.filter((r) => r.summary).length} AI summaries`,
);
