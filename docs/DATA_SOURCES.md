# Data sources

The full record of sources, their terms (quoted), and what the source itself gets wrong is in [SOURCES.md](SOURCES.md). How the text was extracted and measured: [TEXT_FIDELITY.md](TEXT_FIDELITY.md). Permission requests and their status: [permissions/README.md](permissions/README.md).

## In short

| Source | Used for | Terms in force | Files |
| --- | --- | --- | --- |
| Rajya Sabha Debates, Official Report (Part-I) PDFs, and the Debates archive index | Questions and answers of session 267, verbatim, with the prescribed credit on each record | Debates Disclaimer: reuse without permission, attributed, verbatim only | `data/parliament/questions.json`, `data/parliament/questions/<date>.json` |
| Rajya Sabha member list (snapshot) and a reviewed alias table | Grouping spellings of a member's name (#15) | See SOURCES.md | `data/parliament/members-official.json`, `data/parliament/member-aliases.json` |
| Workers AI output (our own) | Labelled English summaries, sample only | Our derived content; whether it counts as "editing" is the open question in the Rajya Sabha letter | `data/parliament/summaries.json`, `data/parliament/summary-rejections.json` |
| Lok Sabha (sansad.in) | Link only | Permission needed to reproduce; not asked yet | none |

`questions.json` and its shards are written by `packages/ingest`; `summaries.json` by `apps/parliament/scripts/summarise.ts`. `members-official.json` is a saved API response. `member-aliases.json` and `summary-rejections.json` are tables reviewed by a person.
