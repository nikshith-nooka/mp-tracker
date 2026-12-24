# Implementation roadmap

State on 2026-12-24, `main` at 6442f67. Nothing is deployed.

## Done

| Issue | PR | What |
| --- | --- | --- |
| #5 | #6 | Permission request drafts for the Lok Sabha Secretariat, PRS and (optional) Rajya Sabha Secretariat. None sent. |
| #7 | #8 | Repo scaffold: npm workspaces, turbo, CI, ingest base. |
| #2 | #9 | Rajya Sabha session 267 ingest: 4,371 records with credit lines and text flags. |
| #3 | #11 | The app in `apps/parliament`: search, question, member, ministry, Lok Sabha and about pages on a Cloudflare Worker; security headers; E2E and axe tests. |
| #10 | #13 | Word spacing fixed in extracted text; glued-word detector ([TEXT_FIDELITY.md](TEXT_FIDELITY.md)). |
| #4 (part) | #14 | Summary generator, grounding check, source hash, review-rejection list; 40-record English sample, 28 shown, 12 rejected on hand review. |
| #12 | #15 | Member names normalised: `member_ids` from `data/parliament/member-aliases.json`. |

## Open issues

- **#1 MP Tracker (parent).** Rajya Sabha verbatim plus labelled AI summaries, Lok Sabha link-outs. Stays open while #4 and #16 are open and the permission letters are unsent.
- **#4 AI summaries (en, hi, te).** English sample done. Open: the full English run, Hindi and Telugu. See "Full summary run" below.
- **#16 Ministry.** 383 records carry the Debates index's ministry instead of the one printed on the answer sheet. Planned fix in the issue: keep the index value as `ministry_index`, take `ministry` from the printed header where the header and the "Will the Minister of" line agree, list the 4 header-only cases, and check that summary hashes still match. Being worked on in a separate branch; not on `main`.

## Next steps

Not built unless stated. Order is a suggestion.

1. **Fix #16**, then rebuild and confirm the summary cache. `sourceHash()` includes `ministry`, so any record whose ministry changes loses its summary until it is regenerated and reviewed.
2. **Full English summary run.** 1,277 records are eligible (no text flags). Issue #4 estimates about 9k neurons, within one or two days of the free 10,000/day. It needs a review plan first: 12 of the 40 sample summaries that passed the grounding check were wrong on hand review, about 30%, mostly the "Not answered" line. Options to decide between: review every summary before it is shown; drop or rework the "Not answered" line; a better prompt or model, measured on the same 40 records. No summary should be shown at scale without one of these.
3. **Hindi and Telugu summaries.** Not started. `checkGrounding()` already normalises Devanagari and Telugu digits, but its named-entity check reads capital letters, which these scripts do not have. Needs its own check and a reviewer who reads each language.
4. **More sessions beyond 267.** The ingest takes `--session`, but `COVER_CORRECTIONS` and `BOUND_IN` in `rajya_sabha.py` hold session 267 dates, the alias table covers only spellings seen in 267, and the app reads one session (`Catalog.session`). [SOURCES.md](SOURCES.md) records that session 268's index held 8 records on 2026-12-24. Needs: multi-session data layout and catalog, per-session source checks, and the Worker CPU and asset limits re-checked ([TECH_STACK.md](TECH_STACK.md)).
5. **Scheduled refresh.** None exists. The ingest is run by hand. A scheduled job would need to respect the one-request-a-second rule, stop on 403/429, open a PR rather than push, and leave review of changed records to a person.
6. **Deploy.** Waits on the owner's OK. Before it: a decision on the domain, a check of the headers and CPU time on the live Worker, and the permission decision below.
7. **Rajya Sabha permission letter.** The optional letter in [permissions/rajya-sabha-secretariat.md](permissions/rajya-sabha-secretariat.md) asks whether summaries beside verbatim text count as "editing" under the Debates Disclaimer. The owner decides whether to send it before showing summaries publicly. If the answer is no, the summaries come off and only verbatim text stays.
8. **Lok Sabha and PRS letters.** Drafted, not sent. Lok Sabha stays link-only until the Lok Sabha Secretariat gives permission.
9. **README.** `README.md` still says `apps/*: none yet`; it should point at `apps/parliament` and these docs. Left out of this change on purpose.
