# MP Tracker

Search what Members of Parliament asked and what the government answered.

- **Rajya Sabha:** questions and answers reproduced verbatim from the official Debates, each with the prescribed credit line and a link to the source, plus a clearly labelled AI summary beside the official text.
- **Lok Sabha:** links to sansad.in only, until the Lok Sabha Secretariat grants permission to reuse its text.

Part of [Civic Stack](https://github.com/nikshith-nooka/civic-stack). **Not an official government site.** Being built: see the open issues.

## Layout

- `packages/ingest`: Python that turns official PDFs into versioned JSON under `data/`. It started as a copy of [civic-stack](https://github.com/nikshith-nooka/civic-stack)'s `packages/ingest` (via medprice) and may drift from it; changes are not synced back.
- `data/parliament/questions.json` (+ `questions/<date>.json`): Rajya Sabha questions and answers of session 267, verbatim, one credit line each, with flags where the extracted text cannot be trusted. Where they come from and on what terms: [docs/SOURCES.md](docs/SOURCES.md). Rebuild from the repo root with `python -m civic_ingest rajya-sabha --session 267` (needs `curl`; downloads about 2 GB of PDFs into the gitignored `.cache/`, one request a second).
- `apps/parliament`: the site, a React Router v7 app on Cloudflare Workers (not deployed). Docs: [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [QA](docs/QA_STRATEGY.md), [tech stack](docs/TECH_STACK.md), [roadmap](docs/IMPLEMENTATION_ROADMAP.md), [data sources](docs/DATA_SOURCES.md).

```sh
npm ci && npm run lint && npx prettier --check .
cd packages/ingest && pip install -e ".[test]" && pytest
```
