# Implementation roadmap

State on 2026-12-24, `main` at fd8406b. Nothing is deployed.

## Done

| Issue | PR | What |
| --- | --- | --- |
| #5 | #6 | Permission request drafts for the Lok Sabha Secretariat, PRS and (optional) Rajya Sabha Secretariat. None sent. |
| #7 | #8 | Repo scaffold: npm workspaces, turbo, CI, ingest base. |
| #2 | #9 | Rajya Sabha session 267 ingest: 4,371 records with credit lines and text flags. |
| #3 | #11 | The app in `apps/parliament`: search, question, member, ministry, Lok Sabha and about pages on a Cloudflare Worker; security headers; E2E and axe tests. |
| #10 | #13 | Word spacing fixed in extracted text; glued-word detector ([TEXT_FIDELITY.md](TEXT_FIDELITY.md)). |
| #4 (part) | #14 | Summary generator, grounding check, source hash, review-rejection list; 40-record English sample, 28 shown and 12 rejected on hand review at merge (26 shown after #18). |
| #12 | #15 | Member names normalised: `member_ids` from `data/parliament/member-aliases.json`. |
| #16 | #18 | Ministry taken from the printed answer sheet for 338 records; index value kept as `ministry_index`; 42 records on 2025-04-01 held back (see #20). The build now shows 26 AI summaries: U3716 and U786 dropped because the summary hash includes `ministry`. |

## Open issues

- **#1 MP Tracker (parent).** Rajya Sabha verbatim plus labelled AI summaries, Lok Sabha link-outs. Stays open while #4 and #20 are open and the permission letters are unsent.
- **#4 AI summaries (en, hi, te).** English sample done. Open: the full English run, Hindi and Telugu. See "Full summary run" below.
- **#20 Misattributed text on 2025-04-01 (top open risk).** Some records that day show another question's answer sheet as their verbatim text. Open; being fixed separately.

## Next steps

Not built unless stated. Order is a suggestion.

1. **Fix #20** (open). Then decide whether to regenerate or re-key the summaries whose hash changed with #18 (U3716 and U786 are no longer shown).
2. **Full English summary run.** 1,277 records are eligible (no text flags). Issue #4 estimates about 9k neurons, within one or two days of the free 10,000/day. It needs a review plan first: 12 of the 40 sample summaries that passed the grounding check were wrong on hand review, about 30%, mostly the "Not answered" line. Options to decide between: review every summary before it is shown; drop or rework the "Not answered" line; a better prompt or model, measured on the same 40 records. No summary should be shown at scale without one of these.
3. **Hindi and Telugu summaries.** Not started. `checkGrounding()` already normalises Devanagari and Telugu digits, but its named-entity check reads capital letters, which these scripts do not have. Needs its own check and a reviewer who reads each language.
4. **More sessions beyond 267.** The ingest takes `--session`, but `COVER_CORRECTIONS` and `BOUND_IN` in `rajya_sabha.py` hold session 267 dates, the alias table covers only spellings seen in 267, and the app reads one session (`Catalog.session`). Blocked on the source: on 2026-12-24 the Debates index had 0 Part-I rows for sessions 268–273 ([SOURCES.md](SOURCES.md), #23); a weekly workflow opens an issue when that changes. Needs: multi-session data layout and catalog, per-session source checks, and the Worker CPU and asset limits re-checked ([TECH_STACK.md](TECH_STACK.md)).
5. **Scheduled refresh.** None exists. The ingest is run by hand. A scheduled job would need to respect the one-request-a-second rule, stop on 403/429, open a PR rather than push, and leave review of changed records to a person.
6. **Deploy.** Waits on the owner's OK. Before it: a decision on the domain, a check of the headers and CPU time on the live Worker, and the permission decision below.
7. **Rajya Sabha permission letter.** The optional letter in [permissions/rajya-sabha-secretariat.md](permissions/rajya-sabha-secretariat.md) asks whether summaries beside verbatim text count as "editing" under the Debates Disclaimer. The owner decides whether to send it before showing summaries publicly. If the answer is no, the summaries come off and only verbatim text stays.
8. **Lok Sabha and PRS letters.** Drafted, not sent. Lok Sabha stays link-only until the Lok Sabha Secretariat gives permission.
9. **README.** `README.md` still says `apps/*: none yet`; it should point at `apps/parliament` and these docs. Left out of this change on purpose.
