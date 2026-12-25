# Tech stack

Versions are the ranges in `package.json`, `apps/parliament/package.json` and `packages/ingest/pyproject.toml` on `main` at fd8406b. "Installed" is from `npm ls --depth=0` after `npm ci`.

## Web app (`apps/parliament`)

| Part | Declared | Installed | Why |
| --- | --- | --- | --- |
| react-router (+ `@react-router/dev`) | ^7.18.8 | 7.18.8 | Server-rendered routes and loaders (`ssr: true` in `react-router.config.ts`). Pages work without JavaScript, including search. |
| react, react-dom | ^19.3.1 | 19.3.1 | UI. `renderToReadableStream` in `app/entry.server.tsx` passes the CSP nonce. |
| isbot | ^5.2.6 | 5.2.6 | Bots get the full document instead of a stream (`entry.server.tsx`). |
| vite | ^8.4.5 | 8.4.6 | Build and dev server. |
| @cloudflare/vite-plugin | ^1.72.4 | 1.72.4 | Builds the Worker and runs it in workerd for `dev` and `vite preview`. |
| wrangler | ^4.177.0 | 4.177.0 | Worker config (`wrangler.jsonc`), `wrangler types`, and `getPlatformProxy` for the summary script. |
| tailwindcss, @tailwindcss/vite | ^4.3.5 | 4.3.5 | Styles (`app/app.css`). |
| Fonts | self-hosted | n/a | Rozha One, Source Serif 4 and IBM Plex Mono in `public/fonts/` with their OFL licences, so `font-src 'self'` holds. |

Runtime: Cloudflare Workers, `compatibility_date` 2026-12-17, `nodejs_compat` (`wrangler.jsonc`). Not deployed.

## Tooling (root `package.json`)

| Part | Declared | Why |
| --- | --- | --- |
| Node | `>=22.12` (`engines`), `.nvmrc` 22, CI 22 | Runs `scripts/*.ts` directly with `--experimental-strip-types`. |
| npm workspaces | `npm@11.19.0` | `apps/*`, `packages/*`. |
| turbo | ^2.11.17 | Runs `build`, `typecheck`, `lint`, `test` per package; `--affected` on PRs. Rebuilds the app when `data/parliament/**` changes (`turbo.json`). |
| typescript | ~6.0.3 | Type checking (`tsc` after `wrangler types` and `react-router typegen`). |
| eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks | ^10.17.0, ^10.0.1, ^8.77.0, ^7.1.1 | Lint. |
| prettier | ^3.10.3 | Formatting, checked in CI. |
| vitest | ^5.1.2 | Unit tests in `app/lib`. |
| @playwright/test | ^1.66.1 | E2E on dev and prod builds (Chromium). |
| @axe-core/playwright | ^4.14.1 | Accessibility checks in E2E. |

## Ingest (`packages/ingest`)

| Part | Version | Why |
| --- | --- | --- |
| Python | `>=3.11` (CI 3.11) | Ingest and tests. |
| pypdf | ==7.4.2 | PDF text in layout and plain modes, page content streams for table, OCR and empty-page flags. |
| wordfreq | ==3.1.1 | English word frequencies for the glued-word detector ([TEXT_FIDELITY.md](TEXT_FIDELITY.md)). |
| pytest | >=8 (extra `test`) | Tests. |
| curl | system | Downloads, one request a second (`fetch()` in `rajya_sabha.py`). |

## AI summaries

Workers AI, model `@cf/meta/llama-3.1-8b-instruct-fp8-fast` (`scripts/summarise.ts`), called from a local script through the wrangler login. Not called at request time.

## Free-tier limits that matter here

Read on 2026-12-24 from Cloudflare's docs. These can change.

From [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), Workers Free:

| Limit | Free plan | This project |
| --- | --- | --- |
| Requests | 100,000/day | Not deployed; no traffic figure. |
| CPU time | 10 ms per HTTP request | Why the 1.2 MB catalog is imported at Worker start (`app/lib/index.server.ts`, `workers/app.ts`) rather than per request. No CPU measurement has been made. |
| Startup time | 1 second | Parsing the catalog happens at startup. Not measured. |
| Memory | 128 MB per isolate | Not measured. |
| Worker size | 64 MiB uncompressed (the page says there is no compressed limit) | `build/server/index.js` was 2,082.08 kB (601.75 kB gzip) in `npx react-router build` output. |
| Static asset files | 20,000 per Worker version | 4,371 record files (`ls public/records \| wc -l`) plus built JS, CSS and fonts. |
| Static asset file size | 25 MiB per file | Largest record 278,105 bytes (`RS-267-S125.json`, from `ls -S public/records`). |

`app/generated/catalog.json` was 1,238,899 bytes (`wc -c`).

From [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/): 10,000 neurons per day free; this model costs 4,119 neurons per million input tokens and 34,868 per million output tokens. `summarise.ts` defaults to a 2,500-neuron budget per run and stops when it is reached; a run can resume another day. Issue #4 estimates about 9k neurons for the 1,277 eligible records.

## Not used

No database, no KV, no D1, no R2, no auth provider, no analytics script. Dependabot and `npm audit` are covered in [SECURITY.md](SECURITY.md).
