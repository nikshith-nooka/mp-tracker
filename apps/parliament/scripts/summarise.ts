/**
 * Issue #4: precompute AI summaries of Rajya Sabha answers with Workers AI
 * (free tier, through wrangler's login; no token is read or written here).
 * Writes data/parliament/summaries.json; scripts/build-data.ts puts the passing
 * ones in each record's `summary` slot. Never runs at request time.
 *
 *   npm run summarise -w @mp-tracker/parliament -- --sample 40
 *   npm run summarise -w @mp-tracker/parliament -- --budget 4000   (one day's share)
 *
 * Resumable: an entry is reused while its source hash, model and prompt
 * version match, so a run can stop at any point and carry on another day.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { getPlatformProxy } from "wrangler";
import type { QuestionRecord } from "../app/lib/record.ts";
import {
  eligible,
  isRejected,
  judge,
  readRecords,
  sourceHash,
  REJECTIONS,
  SUMMARIES,
  type Rejection,
  type Summaries,
} from "./summaries.ts";

const MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
// developers.cloudflare.com/workers-ai/platform/pricing (read 2026-12-24).
const NEURONS_PER_M = { input: 4119, output: 34868 };
const PROMPT_VERSION = "en-v3";
const PROMPT = `You summarise one question asked in India's Rajya Sabha and the government's written answer, for a general reader.
Reply with exactly three lines, no blank lines, each starting with its label, and nothing else:
Asked: <one short sentence, at most 30 words, in your own plain words: what the member wanted to know>
Answered: <one or two short sentences, at most 50 words in all, in plain words: the main facts the government gave>
Not answered: <one short sentence: which parts of the question the answer does not address, or "Nothing obvious.">
Do not copy the question or the answer word for word, and do not start with "Will the Minister".
Rules: use only facts in the text. Copy every number, amount, date and name exactly as written in the text. Do not add names, numbers, dates, places or schemes that are not in the text. Do not give opinions.`;

const { values: opts } = parseArgs({
  options: {
    sample: { type: "string" },
    seed: { type: "string", default: "267" },
    budget: { type: "string", default: "2500" },
  },
});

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
function sample(records: QuestionRecord[], n: number, seed: number) {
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

const squash = (s: string) =>
  s
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

const all = readRecords().filter(eligible);
const targets = opts.sample
  ? sample(all, Number(opts.sample), Number(opts.seed))
  : all;
const budget = Number(opts.budget);
const store: Summaries = JSON.parse(readFileSync(SUMMARIES, "utf8"));
const rejections: Rejection[] = JSON.parse(readFileSync(REJECTIONS, "utf8"));

const { env, dispose } = await getPlatformProxy<{ AI: Ai }>({
  configPath: join(
    dirname(fileURLToPath(import.meta.url)),
    "summarise.wrangler.jsonc",
  ),
});
let spent = 0;
let done = 0;
try {
  for (const r of targets) {
    // Rejected by a reviewer for this source text: never spend neurons on it again.
    if (isRejected(rejections, r)) continue;
    const hash = sourceHash(r);
    const have = store.summaries[r.id];
    if (
      have?.source_sha256 === hash &&
      have.model === MODEL &&
      have.prompt_version === PROMPT_VERSION
    ) {
      // Cached: no call, but the stored text is judged again by the current checks.
      const text = (have.en ?? have.raw)!;
      const reason = judge(text, r);
      delete have.en;
      delete have.raw;
      delete have.dropped;
      Object.assign(
        have,
        reason ? { dropped: reason, raw: text } : { en: text },
      );
      continue;
    }
    if (spent >= budget) {
      console.log(`budget of ${budget} neurons reached; run again to carry on`);
      break;
    }
    const text = `Subject: ${r.subject}\nMinistry: ${r.ministry}\n\nQUESTION:\n${squash(r.question_text)}\n\nANSWER:\n${squash(r.answer_text)}`;
    const out = (await env.AI.run(MODEL, {
      messages: [
        { role: "system", content: PROMPT },
        {
          role: "user",
          content: `${text}\n\nNow reply with the three lines, starting with "Asked:".`,
        },
      ],
      max_tokens: 300,
      temperature: 0,
    })) as {
      response?: string;
      usage?: { prompt_tokens: number; completion_tokens: number };
    };
    const usage = out.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
    const neurons =
      (usage.prompt_tokens * NEURONS_PER_M.input +
        usage.completion_tokens * NEURONS_PER_M.output) /
      1e6;
    spent += neurons;
    const en = (out.response ?? "").trim().replace(/\n\s*\n/g, "\n");
    const reason = judge(en, r);
    store.summaries[r.id] = {
      model: MODEL,
      prompt_version: PROMPT_VERSION,
      generated_on: new Date().toISOString().slice(0, 10),
      source_sha256: hash,
      usage: { ...usage, neurons: Math.round(neurons * 100) / 100 },
      ...(reason ? { dropped: reason, raw: en } : { en }),
    };
    // Written after every record, so a stop loses at most one call.
    writeFileSync(SUMMARIES, JSON.stringify(store, null, 1) + "\n");
    done++;
    console.log(`${r.id}: ${reason ?? "ok"} (${neurons.toFixed(1)} neurons)`);
  }
  writeFileSync(SUMMARIES, JSON.stringify(store, null, 1) + "\n");
} finally {
  await dispose();
}
console.log(
  `${done} generated, about ${spent.toFixed(0)} neurons (estimated from tokens)`,
);
