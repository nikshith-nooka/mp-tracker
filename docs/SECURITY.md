# Security

What protects MP Tracker as the code stands on `main` at fd8406b. Nothing is deployed, so none of this has been checked on a live host.

## What the site holds

- No user accounts, no login, no forms that post data, no cookies. A search of `apps/parliament/app` and `apps/parliament/workers` for `localStorage`, `sessionStorage`, `document.cookie` and `Set-Cookie` finds nothing.
- The only input is the search query and filters in the URL (GET). The Worker reads them and searches the in-memory catalog. Nothing is stored.
- No database. All data is public Rajya Sabha material, built into static files at build time (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- `wrangler.jsonc` turns on `observability`, so a deployed Worker would keep Cloudflare request logs. That is the only record of visits.

## Response headers

Pages get their headers from `securityHeaders()` in `apps/parliament/workers/app.ts`. A new 16-byte random nonce is made per response.

| Header | Value (production) |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-<per response>'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| `Strict-Transport-Security` | `max-age=31536000` (no `includeSubDomains` or `preload`; the comment says other subdomains of the parent domain are not this project's to pin) |

In dev only, `style-src` adds `'unsafe-inline'` and `connect-src` adds `ws:` for Vite's dev server.

Static assets (built JS and CSS, fonts, `/records/*.json`) do not pass through the Worker. `apps/parliament/public/_headers` gives them `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=31536000` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`. Fonts also get a one-year immutable `Cache-Control`.

`e2e/prod-headers.spec.ts` checks these on the built Worker (see [QA_STRATEGY.md](QA_STRATEGY.md)).

## Other code-level guards

- `loadRecord()` in `app/lib/index.server.ts` only fetches `/records/<id>.json` for an id that is in the catalog, so the URL cannot be used to request other asset paths.
- `scripts/build-data.ts` refuses a record id that is not `[A-Za-z0-9-]+` before using it as a file name.
- React escapes all record text. Verbatim text is rendered as text in `<pre>`, not as HTML.
- The Lok Sabha link uses `rel="noopener noreferrer"`; PDF links use `rel="noopener"`.

## Secrets

- The repo needs no secrets to build, test or run. CI (`.github/workflows/ci.yml`) uses no secrets and sets `permissions: contents: read`.
- `scripts/summarise.ts` calls Workers AI through wrangler's local login (`getPlatformProxy`). It reads and writes no token.
- `.gitignore` excludes `.dev.vars*` and `.wrangler/`.
- Check run for this doc: `git log -p origin/main -- . ':!data' ':!package-lock.json' ':!*.png' ':!*.woff2' | grep -cE "^\+.*(CLOUDFLARE_API_TOKEN|api_token|BEGIN [A-Z ]*PRIVATE KEY|sk-[A-Za-z0-9]{20}|ghp_[A-Za-z0-9]{20})"` returned 0. This is a pattern grep, not a full secret scanner; none (gitleaks, trufflehog) is installed or in CI.

## Dependencies

- CI runs `npm audit --omit=dev --audit-level=high` on every PR and push to `main`; a high or critical advisory in a runtime dependency fails the build. Run locally on this commit: `found 0 vulnerabilities`.
- Dev dependencies are not audited in CI.
- `.github/dependabot.yml` opens weekly grouped minor and patch PRs for npm (root), pip (`packages/ingest`) and GitHub Actions. npm major updates are ignored and need a deliberate upgrade.
- Python dependencies are pinned exactly in `packages/ingest/pyproject.toml` (`pypdf==7.4.2`, `wordfreq==3.1.1`). There is no `pip-audit` step.

## Threat model

The main risks are to accuracy and attribution, not to user data.

| Threat | What happens | What the code does now | Gap |
| --- | --- | --- | --- |
| Another question's text shown as verbatim (top open risk) | A record shows a different question's answer sheet as its official text. | Nothing specific yet. | Issue #20, open: on 2025-04-01 some records hold another question's answer sheet as their `question_text` and `answer_text`, and the app shows it as verbatim unless another flag already withholds the text. Being fixed separately. |
| Tampered data | A changed shard puts words in a member's or minister's mouth. | `readRecords()` checks each shard's SHA-256 and count against `questions.json` and stops the build. Each record keeps `source.pdf_sha256` and links to the official PDF. | Someone who can commit can change a shard and its hash together. Review of PRs that touch `data/` is the control. There is no signed or independent hash. |
| Misattribution | A question shown under the wrong member, ministry or date. | `members` is shown as printed; the data marks weaker cases with `members_from_index` and `members_unmatched` (the page does not show these flags). Member pages group by `member_ids` from a reviewed alias table (#15). The ingest `check()` ties every credit to its page range. | #16 is fixed (PR #18): 338 records now take the ministry printed on the answer sheet, with the index value kept as `ministry_index`. 42 records on 2025-04-01 were held back on the index value because of #20. Name matching is still by alias table, not by a source member id. |
| Garbled text shown as verbatim | Extraction errors presented as the official wording. | `textStatus()` withholds text flagged unreliable or OCR and puts table or empty-page text behind an "unverified" label. `glued_words` flags run-together words. Detail: [TEXT_FIDELITY.md](TEXT_FIDELITY.md). | The detectors are heuristics. Text marked `verified` has not been read against the PDF line by line. |
| AI summary errors | A summary states something the answer does not say. | Summaries are labelled, shown beside the official text, and only for records with no text flags. A summary is shown only if it passes the grounding check and source hash **and** a person marked it `ok` in `data/parliament/summary-reviews.json` for that exact source hash; all three are re-applied at build time. The generator never writes reviews, so an unreviewed summary never reaches a page. | Under the strict rubric (PR #22) about a third of summaries that passed the grounding check were wrong; review is what keeps them off. One reviewer, not two. Someone who can commit can add an `ok` entry; review of PRs that touch `data/` is the control. The full run needs review capacity to match (#4). |
| Clickjacking, script injection | Page framed or script injected. | `frame-ancestors 'none'`, nonce-only `script-src`, `object-src 'none'`, `base-uri 'none'`. | None known. |

Not claimed: that the site cannot be attacked, or that the data is free of errors.

## Reporting

No private reporting channel is set up; report problems through this repo's issues. A private channel is not built.
