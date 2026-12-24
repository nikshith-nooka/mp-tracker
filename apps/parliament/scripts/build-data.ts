/**
 * Build step: data/parliament -> the Worker's compact index and one static
 * JSON file per question. Reads the data, never changes it.
 *   app/generated/catalog.json   imported by the Worker (metadata + word index)
 *   public/records/<id>.json     the full record, byte-for-byte values, served as a static asset
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalog } from "../app/lib/catalog.ts";
import type { QuestionRecord } from "../app/lib/record.ts";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = join(app, "../../data/parliament");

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
if (records.length !== index.meta.record_count) throw new Error("record count");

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
    `${catalog.ministries.length} ministries, ${Object.keys(catalog.words).length} words indexed`,
);
