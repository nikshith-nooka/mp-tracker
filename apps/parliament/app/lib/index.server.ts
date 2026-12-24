/**
 * The search index, held in the Worker: imported statically so it is parsed
 * when the Worker starts, not inside a request's 10 ms of CPU (free plan).
 */
// ?raw: a string parsed once, so TypeScript never infers the 1 MB literal.
import catalog from "../generated/catalog.json?raw";
import type { Catalog } from "./catalog.ts";
import type { QuestionRecord } from "./record.ts";
import { openIndex } from "./search.ts";

export const ix = openIndex(JSON.parse(catalog) as Catalog);
export const byId = new Map(ix.questions.map((q) => [q.id, q]));

/** The full record, from the static asset scripts/build-data.ts wrote. */
export async function loadRecord(
  assets: Fetcher,
  requestUrl: string,
  id: string,
): Promise<QuestionRecord | undefined> {
  if (!byId.has(id)) return undefined; // only ids from the index reach the fetch
  const res = await assets.fetch(new URL(`/records/${id}.json`, requestUrl));
  if (!res.ok) throw new Error(`record ${id}: HTTP ${res.status}`);
  return (await res.json()) as QuestionRecord;
}
