/**
 * Issue #4: precompute AI summaries of Rajya Sabha answers with Workers AI
 * (free tier, through wrangler's login; no token is read or written here).
 * Writes data/parliament/summaries.json; scripts/build-data.ts puts the passing
 * ones that a person marked ok (scripts/review.ts) in each record's `summary` slot. Never runs at request time.
 *
 *   npm run summarise -w @mp-tracker/parliament -- --sample 40
 *   npm run summarise -w @mp-tracker/parliament -- --ids RS-267-U786,RS-267-U3716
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
import {
  compose,
  eligible,
  isRejected,
  judge,
  messagesFor,
  PROMPT_VERSION,
  questionParts,
  readRecords,
  sample,
  sourceHash,
  REVIEWS,
  SUMMARIES,
  type Review,
  type Summaries,
} from "./summaries.ts";

// Gemma 4 26B-A4B (a mixture of experts, 4B active): far better than Llama 3.1
// 8B at telling which parts went unanswered, at about 13 neurons a record
// (issue #4, PR evidence). Thinking is off: it spends output tokens, and so
// neurons, without showing in the reply.
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
// developers.cloudflare.com/workers-ai/platform/pricing (read 2026-12-24);
// used only when the response does not report its own neurons.
const NEURONS_PER_M = { input: 9091, output: 27273 };

const { values: opts } = parseArgs({
  options: {
    sample: { type: "string" },
    ids: { type: "string" },
    seed: { type: "string", default: "267" },
    budget: { type: "string", default: "2500" },
  },
});

const all = readRecords().filter(eligible);
const targets = opts.ids
  ? all.filter((r) => opts.ids!.split(",").includes(r.id))
  : opts.sample
    ? sample(all, Number(opts.sample), Number(opts.seed))
    : all;
const budget = Number(opts.budget);
const store: Summaries = JSON.parse(readFileSync(SUMMARIES, "utf8"));
// Read only: this script never writes a review, so it can never mark its own output ok.
const reviews: Review[] = JSON.parse(readFileSync(REVIEWS, "utf8"));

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
    if (isRejected(reviews, r)) continue;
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
    const out = (await env.AI.run(
      MODEL as keyof AiModels,
      {
        messages: messagesFor(r),
        max_tokens: 400,
        temperature: 0,
        chat_template_kwargs: { enable_thinking: false },
      } as never,
    )) as {
      choices?: { message?: { content?: string } }[];
      usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        neurons?: number;
      };
    };
    const usage = out.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
    const neurons =
      usage.neurons ??
      (usage.prompt_tokens * NEURONS_PER_M.input +
        usage.completion_tokens * NEURONS_PER_M.output) /
        1e6;
    spent += neurons;
    const reply = (out.choices?.[0]?.message?.content ?? "").trim();
    const en = compose(reply, questionParts(r.question_text)) ?? reply;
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
