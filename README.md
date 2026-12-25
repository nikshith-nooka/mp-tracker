# MP Tracker

Search what members of the Rajya Sabha asked and what the government answered, with every answer shown as the Official Report printed it and linked to its source PDF.

[Live site](https://mp-tracker-parliament.nikshithnooka.workers.dev) · [![CI](https://github.com/nikshith-nooka/mp-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/nikshith-nooka/mp-tracker/actions/workflows/ci.yml)

**Not an official government site.** It is an independent, non-commercial project and part of [Civic Stack](https://github.com/nikshith-nooka/civic-stack).

**Status:** being built; see the [open issues](https://github.com/nikshith-nooka/mp-tracker/issues). This README describes the `main` branch. The live site may be behind `main`.

<img src="apps/parliament/docs/redesign-after-summary-1280.png" alt="A question page: the credit line and PDF links, the question and answer as printed, and a labelled AI summary beside them" width="720">

_A question page as built from `main`._

## What it does

- **Search Rajya Sabha questions** by words, a member's name or a ministry. Search is a plain form, so it works without JavaScript.
- **Shows each question and answer verbatim**, with the credit line the Rajya Sabha prescribes and a link to the day's Official Report PDF.
- **Says so when the extracted text cannot be trusted.** Those pages show the PDF link instead of the text, or put the text behind a label saying it is unverified. The PDF is always the authority.
- **Shows a labelled AI summary beside the official text, never instead of it**, and only after a person has read it against the source and marked it `ok`.
- **Lists questions by member and by ministry.** These pages count questions. They do not rank, score or judge anyone.
- **Lok Sabha: links out only.** The Lok Sabha page links to sansad.in. No Lok Sabha text or metadata is stored or shown.

Coverage is one session: Rajya Sabha session 267 (Budget Session, 31 January to 4 April 2025).

## How it works

```
Rajya Sabha Debates index + Part-I PDFs
        |  packages/ingest  (python -m civic_ingest rajya-sabha --session 267)
        v
data/parliament/questions.json + questions/<date>.json   (25 shards)
data/parliament/summaries.json, summary-reviews.json, member-aliases.json
        |  apps/parliament/scripts/build-data.ts  (npm run data; runs before build and dev)
        v
app/generated/catalog.json   public/records/<id>.json    (both gitignored)
        |  react-router build  (Vite + @cloudflare/vite-plugin)
        v
Cloudflare Worker (workers/app.ts) + static assets
```

| Part | What it uses |
| --- | --- |
| Ingest (`packages/ingest`) | Python 3.11+, pypdf 7.4.2, wordfreq 3.1.1, `curl` for downloads (one request a second, cached in `.cache/`) |
| Site (`apps/parliament`) | React Router v7 with server rendering, React 19, Vite 8, Tailwind CSS 4, on Cloudflare Workers |
| Search | An inverted word index built at build time and held in the Worker's memory. No database |
| AI summaries | Workers AI model `@cf/google/gemma-4-26b-a4b-it`, called from a local script run by hand. Nothing calls a model at request time |
| Tests and checks | vitest, pytest, Playwright with axe, Lighthouse CI, ESLint, Prettier, turbo |

Three rules shape the code:

1. **Verbatim or not at all.** The ingest changes only layout (word spacing), never wording. Each record carries flags for text that cannot be trusted, and the question page decides what to show from those flags alone (`textStatus()` in `apps/parliament/app/lib/record.ts`).
2. **The build checks the data.** It stops if a shard's SHA-256 or record count differs from `questions.json`.
3. **A summary must pass four checks at build time:** the record has no text flags, the summary's hash matches the exact source text the model read, it passes a grounding check (every number, date and capitalised word must appear in the source), and a person's `ok` review exists for that same source hash. The script that generates summaries never writes the reviews file.

More detail: [architecture](docs/ARCHITECTURE.md), [tech stack](docs/TECH_STACK.md), [security](docs/SECURITY.md), [QA strategy](docs/QA_STRATEGY.md), [roadmap](docs/IMPLEMENTATION_ROADMAP.md).

## Results

All figures are for session 267 and come from the committed data, the docs or test runs.

**Coverage and count check**

- 4,371 questions on 25 answer dates: 100 oral answers with supplementaries, 271 written starred, 4,000 written unstarred ([docs/SOURCES.md](docs/SOURCES.md)).
- The ingest fails unless it writes exactly the Debates index's own row count (4,371) with no duplicate ids. Unstarred numbers run 1 to 4000 with none missing.
- Starred questions 64, 113, 123 and 215 are in neither the written nor the oral records of the index. Why is not verified.

**How much text is shown as verbatim** (counted from the data on `main` with the rule in `textStatus()`)

| Status | Questions | What the page shows |
| --- | --- | --- |
| Verified | 1,292 | The question and answer text as extracted |
| Unverified | 2,632 | The PDF link first; the text behind a label saying it is unverified (mostly answers with tables) |
| Withheld | 447 | A note with the reasons and the PDF links. No text |

All 100 oral answers are withheld: 97 contain Hindi, which the PDF library garbles, and the other 3 have garbled or glyph-coded text. What each flag means and how often it is raised is in [docs/SOURCES.md](docs/SOURCES.md).

**Word spacing** ([docs/TEXT_FIDELITY.md](docs/TEXT_FIDELITY.md))

- On a hand-checked sample of 57 records, the chosen extraction method had a spacing error in 3 records, against 25 for the method it replaced.
- Only points where the extractors disagreed were checked against the page image. An error common to every extractor would not show up.
- The glued-word detector is a lower bound. Records it catches are withheld; it does not see every kind of spacing error.

**AI summaries** ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), section 5)

- An English sample only. 77 summaries are stored; hand review recorded 76 verdicts, 42 `ok` and 34 `rejected`. The build shows exactly the 42.
- Under the stricter review, about a third of the summaries that had passed the automatic grounding check were wrong ([docs/SECURITY.md](docs/SECURITY.md)). Hand review is what keeps them off the page. There is one reviewer, not two.
- The full run over every eligible record, and Hindi and Telugu summaries, are not built.

**Tests**

| Suite | Count | Command |
| --- | --- | --- |
| Unit (vitest) | 51 | `npm test -w @mp-tracker/parliament` |
| Ingest (pytest) | 47 | `cd packages/ingest && pytest` |
| End to end on the dev server (Playwright + axe) | 13 | `npm run e2e` |
| Security headers on the production build (Playwright) | 12 | `npm run e2e:prod` |

CI runs all four on every pull request, plus Prettier, ESLint, type checks, a build and `npm audit`. A separate Lighthouse workflow runs on pull requests that touch the app or its data and requires at least 0.95 for performance, accessibility, best practices and SEO on four pages (0.6 for SEO on `/search`, which is `noindex` on purpose). What is not tested is listed in [docs/QA_STRATEGY.md](docs/QA_STRATEGY.md): Chromium only, and no test runs against the deployed Worker.

## Run it locally

You need Node 22.12 or later and npm. The question data is already in the repo, so the site runs without downloading anything.

```sh
git clone https://github.com/nikshith-nooka/mp-tracker.git
cd mp-tracker
npm ci
npm run dev -w @mp-tracker/parliament
```

Open the URL it prints (http://localhost:5173 by default).

Checks:

```sh
npm run lint && npx prettier --check .
npm test                 # unit tests, through turbo
npm run build            # production build
npx playwright install chromium
npm run e2e              # end to end and accessibility, on the dev server
npm run e2e:prod         # security headers, on the built Worker
```

Ingest tests (Python 3.11 or later; they download nothing):

```sh
cd packages/ingest
pip install -e ".[test]"
pytest
```

Rebuild the data from the official PDFs, from the repo root:

```sh
python -m civic_ingest rajya-sabha --session 267
```

This needs `curl` and downloads about 2 GB of PDFs into the gitignored `.cache/`, at one request a second.

## Project layout

```
apps/parliament/        the site: React Router v7 on Cloudflare Workers
  app/routes/           home, search, question, members, ministries, lok-sabha, about
  app/lib/              search, filters, text status, grounding check (with unit tests)
  scripts/              build-data, summarise, review
  workers/app.ts        the Worker: request handler, CSP nonce, security headers
  docs/                 screenshots
packages/ingest/        Python: official PDFs to versioned JSON, with count checks
data/parliament/        questions (25 date shards), member tables, summaries, reviews
docs/                   architecture, sources, text fidelity, security, QA, roadmap
docs/permissions/       draft permission letters
e2e/                    Playwright tests
.github/workflows/      CI, Lighthouse, weekly check for new sessions
```

`packages/ingest` started as a copy of [civic-stack](https://github.com/nikshith-nooka/civic-stack)'s `packages/ingest` (via medprice) and may drift from it. Changes are not synced back.

## Data and licences

| Source | Used for | Terms |
| --- | --- | --- |
| Rajya Sabha Debates, Official Report (Part-I) PDFs, and the Debates archive index | Questions and answers of session 267, verbatim, with the prescribed credit on each record | The Debates Disclaimer: reuse without formal permission, attributed, verbatim only |
| Rajya Sabha member list (snapshot) and a hand-reviewed alias table | Grouping the spellings of a member's name | See [docs/SOURCES.md](docs/SOURCES.md) |
| Workers AI output (our own) | Labelled English summaries, sample only | Whether a summary beside the text counts as "editing" is an open question; a draft letter asks it |
| Lok Sabha (sansad.in) | Link only | Permission is needed to reproduce the text |

The Disclaimer's own words, quoted in [docs/SOURCES.md](docs/SOURCES.md):

> No formal permission is required to use the content provided that the material is appropriately attributed. Suitable acknowledgement is required … in the following form:- "Reproduced from Parliamentary Debates, Rajya Sabha Official Report Session/Vol.\_\_\_\_, No.\_\_\_\_,Date\_\_\_\_\_\_\_\_\_from pg \_\_\_ to Pg \_\_\_".

> There must be faithful verbatim reproduction. No editing etc. is allowed of the matter.

Every question page prints that credit, filled in from the PDF cover and the page range.

**Permission letters.** Drafts to the Lok Sabha Secretariat, PRS Legislative Research and the Rajya Sabha Secretariat are in [docs/permissions/](docs/permissions/README.md). None has been sent.

The site's fonts (Rozha One, Source Serif 4, IBM Plex Mono) are self-hosted with their OFL licence files in `apps/parliament/public/fonts/`.

Full record of sources, terms and what the source itself gets wrong: [docs/SOURCES.md](docs/SOURCES.md) and [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Limitations

- **One session only.** Rajya Sabha session 267. When the sources were read on 2026-12-24 it was the latest session with question rows in the Debates index; sessions 268 to 273 had none. A weekly workflow opens an issue when the index fills in.
- **Most text is not shown as verified.** See the table under Results. Tables lose their grid lines, and merged cells may misalign.
- **The source has its own errors**, recorded in [docs/SOURCES.md](docs/SOURCES.md): 13 March 2025 has no report of its own and its answers are printed in the 17 March report; the 17 March cover prints "Vol. 266" (the credit uses 267, the one reviewed correction); some covers repeat a number, and which numbers are right is not verified; on 1 April 2025 the index's page ranges are 21 pages behind the PDF.
- **Member names are as printed.** Reviewed spellings are grouped on one member page; 11 spellings stay unmatched. Two members with the same name would share a page.
- **Summaries are a small, reviewed sample** in English, checked by one reviewer.
- **Whether Rajya Sabha written answers on sansad.in are covered by the Debates Disclaimer is not verified.** This project uses only the Debates.
- The docs under `docs/` were written against earlier commits, so some of their counts and status notes differ from `main` today.

## Licence

No licence file has been added to this repository yet.
