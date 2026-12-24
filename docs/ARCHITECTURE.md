# Architecture

How MP Tracker gets from the Rajya Sabha's PDFs to a page. Written against `main` at fd8406b. Nothing is deployed.

## Overview

```
Rajya Sabha index API + Part-I PDFs
        │  packages/ingest  (python -m civic_ingest rajya-sabha --session 267)
        ▼
data/parliament/questions.json  +  questions/<date>.json  (25 shards)
data/parliament/summaries.json, summary-rejections.json, member-aliases.json
        │  apps/parliament/scripts/build-data.ts  (npm run data, runs before build and dev)
        ▼
app/generated/catalog.json   public/records/<id>.json
        │  react-router build  (Vite + @cloudflare/vite-plugin)
        ▼
Cloudflare Worker (workers/app.ts) + static assets
```

## 1. Ingest (`packages/ingest`)

- Entry point: `packages/ingest/civic_ingest/__main__.py`. `rajya-sabha` downloads and parses; `member-ids` re-applies `data/parliament/member-aliases.json` to existing records without downloading.
- `civic_ingest/rajya_sabha.py` reads the Debates archive index (`INDEX_API`) for every question of the session, finds each sitting day's Part-I PDF (`DATE_WISE_API`), and cuts out the printed pages the index gives for each question.
- Downloads go through `curl`, at most one request a second, cached in the gitignored `.cache/`. It stops on HTTP 403 or 429 instead of retrying (`fetch()`).
- Text is pypdf's layout-mode extraction with word spaces from plain mode. Only layout changes are allowed; any wording change must be in `CORRECTIONS`. Detail: [TEXT_FIDELITY.md](TEXT_FIDELITY.md).
- `check()` fails the run unless the record count equals the index's own `rowsCount`, ids are unique, and every credit line matches its source fields.
- Output is written by `write()` in `__main__.py`. Above 20,000,000 bytes (`MAX_BYTES`) it splits into one file per date and records each shard's `record_count` and `sha256` in `questions.json`.

Ministry (#16, PR #18): each record keeps the Debates index's value as `ministry_index`. `ministry` is the one printed on the answer sheet where its `MINISTRY OF` header and "Will the Minister of" line, both belonging to the record's own question, name the same ministry; otherwise the index value (`ministry_from_sheet()` in `rajya_sabha.py`, re-applied by `python -m civic_ingest ministry`). A `node -e` count over the shards finds 338 records where `ministry` differs from `ministry_index`. PR #18 left 42 records on 2025-04-01 on the index value because their stored text is another question's answer sheet (issue #20).

Current data, from `node -e` over `data/parliament/questions.json` and its shards: 4,371 records in 25 shards, and `meta.index_rows_count` is 4,371.

## 2. Build step (`apps/parliament/scripts/build-data.ts`)

- `readRecords()` in `scripts/summaries.ts` reads every shard and throws if a shard's SHA-256 or record count differs from `questions.json`, or if the total differs from `meta.record_count`. A hand-edited or truncated shard stops the build.
- It writes two things, both gitignored:
  - `app/generated/catalog.json`: metadata for every question plus an inverted word index (`app/lib/catalog.ts`). Question and answer text are not in it.
  - `public/records/<id>.json`: one full record per question, values as the data holds them, plus a `summary` field when one passed (section 4). An id that is not `[A-Za-z0-9-]+` throws.
- `npm run data -w @mp-tracker/parliament` printed on this commit: `parliament data: 4371 records, 172 members, 55 ministries, 16168 words indexed, 26 AI summaries`.

## 3. The Worker (`apps/parliament`)

- `workers/app.ts` wraps React Router's request handler. It makes a fresh CSP nonce per response and sets the security headers on every page (see [SECURITY.md](SECURITY.md)).
- `app/lib/index.server.ts` imports `catalog.json` statically, so it is parsed when the Worker starts and not inside a request's CPU budget.
- Search, member, ministry and list pages are served from the catalog in memory (`app/lib/search.ts`, `app/lib/filters.ts`). Search is a plain GET form, so it works without JavaScript.
- A question page (`app/routes/question.tsx`) checks the id against the catalog first (`loadRecord()`), then fetches `/records/<id>.json` through the `ASSETS` binding (`wrangler.jsonc`). Unknown ids return 404 without a fetch.
- Routes: `app/routes.ts`.

## 4. How the record's flags drive what is shown

`textStatus()` in `app/lib/record.ts` uses only the record's own flags:

| Status | Flags | Question page shows |
| --- | --- | --- |
| `withheld` | `has_unreliable_text` or `has_ocr_text` | A note with the reasons and the PDF links. No question or answer text. "Answered by" says "See the official PDF". |
| `unverified` | `has_unextracted_page` or `has_unextracted_table` | The note and PDF links first. The text sits inside a closed `<details>` labelled "Show the extracted text (unverified)". |
| `verified` | none of the above | The question and answer text in `<pre>`, as the record holds it. |

Counts on this commit (same `node -e` script as above): 446 withheld, 2,648 unverified, 1,277 verified.

Every question page shows the record's `credit` line (the Rajya Sabha's prescribed wording, filled from the PDF cover and page range by `credit()` in `rajya_sabha.py`) and a link to the day's Part-I PDF, plus the single-question PDF when the index has one. `split_failed` adds a note that the question and answer could not be separated. What each flag means and how often it is raised: [SOURCES.md](SOURCES.md).

Member names: since #15 each `members` entry also has `member_ids` from `data/parliament/member-aliases.json`. Pages print `members` as the Report printed them; `member_ids` are used only to group member pages and for search (`app/lib/catalog.ts`). Entries that are not names (`looksLikeName()`) get no member page.

## 5. AI summaries

Built: a 40-record English sample. Not built: the full run, Hindi and Telugu.

1. `scripts/summarise.ts` (run by hand, never at request time) picks records that pass `eligible()` (no text flags), sends subject, ministry, question and answer to Workers AI model `@cf/meta/llama-3.1-8b-instruct-fp8-fast` at temperature 0, and stores the result in `data/parliament/summaries.json`. It uses wrangler's login through `getPlatformProxy` and `scripts/summarise.wrangler.jsonc`; no token is read or written by the script.
2. `judge()` in `scripts/summaries.ts` drops a summary unless it is exactly three lines (`Asked:`, `Answered:`, `Not answered:`), at most 130 words, and passes `checkGrounding()` (`app/lib/grounding.ts`): every number, date, amount-with-unit and capitalised word or acronym must appear in the source text. It is a word-level heuristic, not entity recognition.
3. Each entry stores `source_sha256`, a hash of exactly the text the model read (`sourceHash()`). If the record changes, the summary no longer matches and is not shown.
4. A person read the sample against the source. Wrong summaries go in `data/parliament/summary-rejections.json` with the same hash, a reason and a date. A rejection applies only to that exact source text.
5. `summaryFor()` runs at build time and re-checks all of the above (eligibility, hash, `judge()`, rejections), so a hand-edited `summaries.json` cannot put an ungrounded summary on a page.

`summaries.json` has 40 entries; all 40 passed `judge()` when generated, and a person rejected 12 of them, so 12 of 40 summaries that passed the automated checks were wrong on review. After the ministry fix the build shows 26: the hash includes `ministry`, so RS-267-U3716 and RS-267-U786 no longer match their source and drop out. (Three rejected records, U2509, U1617 and U42, also changed hash; they were not shown before either.) Whether to regenerate or re-key these is open.

On the page, the summary sits in its own section headed "AI summary, may contain errors, read the official text", after the credit line and before the verbatim text. It does not replace the text.

## 6. Lok Sabha

`app/routes/lok-sabha.tsx` is a static page with a link to `https://sansad.in/ls/questions/questions-and-answers` that opens in a new tab with `rel="noopener noreferrer"`. No Lok Sabha text or metadata is stored or framed. Why: [SOURCES.md](SOURCES.md) and [permissions/](permissions/README.md).
