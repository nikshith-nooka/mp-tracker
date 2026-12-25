# QA strategy

What is tested, how to run it, and what is not tested. Counts below are from runs on `main` at fd8406b on 2026-12-24.

## Summary

| Suite | Where | Count | Command | In CI |
| --- | --- | --- | --- | --- |
| Unit (vitest) | `apps/parliament/app/lib/*.test.ts` | 40 tests in 4 files | `npm test -w @mp-tracker/parliament` | `node` job (via turbo) |
| Ingest (pytest) | `packages/ingest/tests/` | 34 tests | `cd packages/ingest && pip install -e ".[test]" && pytest` (Python 3.11+) | `python` job |
| E2E dev (Playwright + axe) | `e2e/parliament.spec.ts` | 12 tests | `npm run e2e` | `e2e` job |
| E2E prod headers (Playwright) | `e2e/prod-headers.spec.ts` | 12 tests | `npm run e2e:prod` | `e2e-prod` job |
| Lighthouse (mobile, 3 runs) | `lighthouserc.json` | 4 pages | `npm run build -w @mp-tracker/parliament`, `vite preview --port 4181`, then `npx @lhci/cli@0.18.0 collect && npx @lhci/cli@0.18.0 assert` | `lighthouse` workflow, on PRs touching `apps/parliament`, `data/parliament` or its config |
| Format, lint, types, build | whole repo | n/a | `npx prettier --check .`, `npm run lint`, `npx turbo run typecheck lint test build` | `node` job |

Counts came from `npm test -w @mp-tracker/parliament`, `pytest -v`, `npx playwright test --list` and `npx playwright test -c playwright.prod.config.ts --list`.

CI is `.github/workflows/ci.yml`. It runs on every pull request and on pushes to `main`. On PRs, turbo runs only packages affected since the base branch (`--affected`); `main` runs everything.

## Unit tests (vitest)

- `record.test.ts`: `textStatus()` decides withheld, unverified and verified from the flags alone; kind codes; search tokens; member-name keys and which strings count as names.
- `grounding.test.ts`: `checkGrounding()` passes numbers, dates and words that are in the source (with commas, leading or trailing zeros, Indic digits) and fails numbers, dates, months, amounts with the wrong unit, partial decimals, percentages and names that are not.
- `summaries.test.ts`: `summaryFor()` shows a summary only with an `ok` review for its current source hash: unreviewed, rejected, or approved for older text is hidden, the latest verdict wins, and a review of another record does not apply. It also hides summaries that are ungrounded, stale (source changed) or on a flagged record, and checks that `summarise.ts` never writes the reviews file.
- `search.test.ts`: catalog order, member grouping by `member_ids`, common-word handling, duplicate ids refused, AND search, prefix match, filters and paging.

## Ingest tests (pytest)

- `test_rajya_sabha.py`: cover parsing (Vol. and No., the one recorded correction), page-number stripping, member and minister splitting, `respace()`, the glued-word detector, the credit format, and `check()` failing on duplicate ids, wrong count or bad credit.
- Six golden records (`tests/fixtures/rs267/`, ids S14, S151, S361, U237, U344, U4000) are rebuilt from saved page text and must equal the committed record in `data/parliament` exactly, including flags.
- Checks over all committed data: record count equals the index's `rowsCount`; every credit matches its fields; no record shown as verbatim has glued words; `has_unreliable_text` always comes with `unreliable_reasons`.
- Ministry (#16): `test_ministry_from_sheet` (parametrised) checks the header and "Will the Minister" rule, and `test_committed_ministry_is_the_sheet_rule_applied_to_the_index_value` checks every committed record against it.
- `test_members.py`: every alias maps to a member in `members-official.json` who sat in session 267, and committed `member_ids` match the alias table.
- `test_checks.py`, `test_row_count.py`: row-count and PDF-hash helpers.

These tests do not download anything. A full re-ingest (`python -m civic_ingest rajya-sabha --session 267`, about 2 GB of PDFs per the README) is not run in CI.

## E2E on the dev server (`npm run e2e`)

`playwright.config.ts` starts `npm run dev` for `apps/parliament` on port 5181. Fixture records are chosen from the real data by their flags (`e2e/records.ts`), so the tests keep working after a re-ingest.

Covers: search with JavaScript disabled, then a clean question with verbatim text, credit line and PDF links; a withheld record shows the note and PDF, not the text; an unverified record's text sits behind a label after the note; an AI summary is labelled and placed beside the verbatim text and after the credit; no summary block on a record without one or on a rejected one; member page counts; the Lok Sabha link opens sansad.in in a new tab; the not-official footer on every page; the skip link.

Accessibility: `@axe-core/playwright` with its default rules runs on 12 pages (home, search, four question types, members, ministries, one ministry, Lok Sabha, about, 404) plus one member page, at 390 px and 1280 px wide. Any violation fails.

## E2E on the production build (`npm run e2e:prod`)

`playwright.prod.config.ts` runs `npm run build`, then `vite preview`, which runs the built Worker in workerd. For 10 routes it checks: a nonce in `script-src`, no `'unsafe-inline'`, a different nonce on the next response, `object-src 'none'`, `frame-ancestors 'none'`, the other headers in [SECURITY.md](SECURITY.md), that every `<script>` tag carries the nonce, and that the browser logs no CSP violation. Two static assets (a record JSON and a font) are checked for the `_headers` values.

This is a local workerd run, not a deployed Worker.

## Lighthouse on the production build

`.github/workflows/lighthouse.yml` builds the app, serves it with `vite preview` on port 4181 (the built Worker in workerd, as `playwright.prod.config.ts` does), and runs `@lhci/cli@0.18.0` (Lighthouse 13.9.0, default mobile settings, 3 runs per page). Pages: `/`, `/search?q=railway`, a verified question with an AI summary (`/questions/RS-267-U3716`) and a withheld one (`/questions/RS-267-S1`). Performance, accessibility, best practices and SEO must each be at least 0.95 on the median of the 3 runs. The exception is SEO on `/search`, which is `noindex` on purpose: that fails the `is-crawlable` audit and caps the score at 0.6, so 0.6 is asserted there, and any other SEO failure on that page still fails. Reports go to the `lighthouse-report` workflow artifact only, with no public storage and no LHCI server.

## Known gaps

- Chromium only. No Firefox or Safari run.
- No test against a deployed Worker; nothing is deployed.
- `scripts/summarise.ts` (the Workers AI call, sampling, budget) has no automated test. Its output is checked by `judge()` and by hand review.
- The grounding check cannot tell a wrong meaning built from the right words. Hand review caught 12 of 40 such summaries; there is no automated test for that, which is why a summary is shown only after a person marks it `ok`.
- "Verified" text is text with no flags raised. It has not been compared line by line with the PDFs beyond the six golden records and the measurements in [TEXT_FIDELITY.md](TEXT_FIDELITY.md).
- Issue #20 (open): no test catches a record whose stored text is another question's answer sheet. On 2025-04-01 such records are shown as verbatim unless another flag already withholds them.
- No Python linter or type checker in CI. No dev-dependency audit.
- No performance or CPU-time test for the Workers free plan's 10 ms limit (see [TECH_STACK.md](TECH_STACK.md)).
- Axe finds a subset of accessibility issues. No screen-reader or manual keyboard pass is recorded.
- No Hindi or Telugu summaries exist, so none are tested.
