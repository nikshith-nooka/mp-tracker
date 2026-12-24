# MP Tracker

Search what Members of Parliament asked and what the government answered.

- **Rajya Sabha:** questions and answers reproduced verbatim from the official Debates, each with the prescribed credit line and a link to the source, plus a clearly labelled AI summary beside the official text.
- **Lok Sabha:** links to sansad.in only, until the Lok Sabha Secretariat grants permission to reuse its text.

Part of [Civic Stack](https://github.com/nikshith-nooka/civic-stack). **Not an official government site.** Being built: see the open issues.

## Layout

- `packages/ingest`: Python that turns official PDFs into versioned JSON under `data/`. It started as a copy of [civic-stack](https://github.com/nikshith-nooka/civic-stack)'s `packages/ingest` (via medprice) and may drift from it; changes are not synced back.
- `apps/*`: none yet.

```sh
npm ci && npm run lint && npx prettier --check .
cd packages/ingest && pip install -e ".[test]" && pytest
```
