# Sources

Read on 2026-12-24. Quotes are verbatim.

## Rajya Sabha questions and answers: the Official Report (Debates), Part-I

**Where the answers are.** The Rajya Sabha page "Official Debates", <https://sansad.in/rs/debates/officials>, lists the Debates by sitting date. For each date, `https://sansad.in/api_rs/debate/date-wise-debate?sessionNo=<n>&date=<d/m/yyyy>&locale=en` (the endpoint that page calls) returns three PDFs on `cms.rajyasabha.nic.in`: `Floor`, `Part-1 Questions and Answers` and `Hindi`. The Part-1 PDF holds the oral answers (with supplementaries) and the written answers. Its cover, for example 4 April 2025 (<https://cms.rajyasabha.nic.in/UploadedFiles/Debates/OfficialDebatesDatewise/Part-1QuestionAnswers/267/442025/20250404.pdf>, 1014 pages):

> Vol. 267 … No. 24 … PARLIAMENTARY DEBATES … RAJYA SABHA … OFFICIAL REPORT (FLOOR, HINDI & ENGLISH VERSIONS) (PART-I) … © RAJYA SABHA SECRETARIAT … Written Answers to Starred Questions (English Version) 1-60 … Written Answers to Unstarred Questions (English Version) 61 -495

Each answer in it is the ministry's answer sheet ("GOVERNMENT OF INDIA / MINISTRY OF … / RAJYA SABHA / UNSTARRED QUESTION NO-4000 …", the member, the question, "ANSWER", the minister and the answer), with the Report's page number printed at the foot of each page.

**The index.** The same page's text search calls the Debates archive, `https://integration.rajyasabha.digital/rsdebate/api/restv4/`. Its collections (`collections/detail`): "Part 1(Question And Answer)" ("Questions and Answers - Oral Questions with Answers and Short Notice Questions") and "Part 2(Other than Question and Answer)". `fetch/all?collectionId=1&sessionNo=(267)` lists every question of a session with date, `questionNo`, `questionType` (Starred/Unstarred), `debateTitleSubject` ("WRITTEN ANSWERS TO STARRED QUESTIONS", "WRITTEN ANSWERS TO UNSTARRED QUESTIONS", "ORAL ANSWERS TO QUESTIONS"), `title`, `ministry`, `questionerName`, `ministerName`, `pageNoFromTo` (the printed pages in that day's Part-I) and a one-question PDF (`files`, e.g. `IQ_267_04042025_U4000_p493-495.pdf` on `bucketapi.rajyasabha.digital`). For U4000 the three pages of that file extract to text identical to printed pages 493–495 of the 4 April Part-I PDF (checked with pypdf, all three pages equal).

**What identifies an item:** Vol. (= session number) and No. from the Part-I cover; date; printed page range; question number; starred/unstarred; ministry; member(s); answering minister. Note: the Floor version of the same day has a different No. (4 April 2025: Floor "Vol. 267 No. 26", Part-I "Vol. 267 No. 24"), so the credit takes No. from the Part-I cover.

**Terms.** The "Disclaimer" link on <https://sansad.in/rs/debates/officials> opens <https://sansad.in/uploads/Disclaimer_RSD_FV_ENGLISH_6720645cc7.pdf> (SHA-256 `8f0ceac033cb6d9500b7955884f62766b8e2e0de0fb9b97513d90b2d70a1080b`, re-downloaded and matched on 2026-12-24):

> No formal permission is required to use the content provided that the material is appropriately attributed. Suitable acknowledgement is required … in the following form:- "Reproduced from Parliamentary Debates, Rajya Sabha Official Report Session/Vol.____, No.____,Date_________from pg ___ to Pg ___".

> There must be faithful verbatim reproduction. No editing etc. is allowed of the matter.

**Coverage.** The Part-I written answers are part of the publication the Disclaimer names: the PDF is titled "PARLIAMENTARY DEBATES RAJYA SABHA OFFICIAL REPORT … (PART-I)", it is listed on the same Official Debates page that links the Disclaimer, and its cover gives exactly the Vol./No./Date/page fields the credit asks for. We use this, not the separate Questions search (sansad.in/rs/questions), whose terms we have not checked.

**What we take (issue #2).** Session 267 (Budget Session 2025), every record of the index for `collectionId=1&sessionNo=(267)`: 4,371 questions on 25 answer dates (100 oral answers with supplementaries, 271 written starred, 4,000 written unstarred). It is the latest session whose index is complete; session 268 (Monsoon 2025) held 8 records on 2026-12-24. Text comes from each day's Part-I PDF, pages as the index gives them; Vol./No./Date for the credit come from that PDF's cover. Output: `data/parliament/questions.json` (meta and a list of per-date shards) and `data/parliament/questions/<date>.json` (records), 37 MB in all.

**Count check.** The ingest fails unless it writes exactly the index's own `rowsCount` (4,371), with no duplicate ids. Unstarred numbers run 1–4000 with none missing. Starred 64, 113, 123 and 215 are in neither the written nor the oral records of the index; why (withdrawn, postponed, or missing from the archive) is NOT VERIFIED.

**What the source itself gets wrong, and what we do**
- 13 March 2025 has no Part-I of its own (the date-wise listing returns `[]`). Its answers are printed in the 17 March Part-I, pages 863–1264, under "WRITTEN ANSWERS TO STARRED AND UNSTARRED QUESTIONS SET FOR THE 13th MARCH, 2025", whose footnote reads: "The sitting of the Rajya Sabha on Thursday, 13th March, 2025 was adjourned on account of interruption. Answers to Questions put down in the lists for that day were laid on the Table of the House on Monday,17nd March, 2025". Those records keep `date` 2025-03-13; their credit names the 17 March report (`source.report_date`).
- The 17 March cover prints "Vol. 266". Session 267 ran 31 Jan–4 Apr 2025 and the 12 March cover reads "Vol. 267 No. 10", so the credit uses 267. This is the one reviewed correction (`COVER_CORRECTIONS`), recorded in `meta.cover_corrections`.
- Covers repeat a No.: 19 and 20 March both print "No. 14", 1 and 3 April "No. 23", 2 and 4 April "No. 24" (and 19 March says "Friday"). We keep No. as printed; the date in each credit tells them apart. Listed in `meta.cover_numbers_repeated`. Which numbers are right is NOT VERIFIED.

**How far "verbatim" goes.** The text is pypdf's layout-mode extraction with word spaces taken from pypdf's plain mode, changed only in layout (see `rajya_sabha.py`; how it was chosen and measured: [TEXT_FIDELITY.md](TEXT_FIDELITY.md)). Where that cannot be trusted, the record says so, and the site should show the PDF link rather than the text:
- `has_unreliable_text` (446), with `unreliable_reasons`: `hindi` (117; pypdf garbles it: wrong vowel signs, legacy-font control characters), `garbled` (163; fonts that extract as glyph codes or control characters), `ocr` (72; scanned pages), `layout_failed` (31; layout mode failed, plain text used) and `glued_words` (200; words or table numbers still run together, by the detector in TEXT_FIDELITY.md). All 100 oral answers are flagged: 97 contain Devanagari (Hindi supplementaries), the other 3 garbled or glyph-coded text.
- `has_ocr_text` (72): scanned pages whose text is an OCR layer. Example: RS-267-U237's page prints "(SHRI PANKAJ CHAUDHARY)"; its OCR text reads "SHRI PANKAJ HA DHA".
- `has_unextracted_page` (76): a page with (almost) no text, such as an image or a title page.
- `has_unextracted_table` (2,868): a page with ruled tables. Cells are extracted in their columns, but the grid lines are not, and merged cells may misalign.
- `split_failed` (168): no "ANSWER" line found, so the whole text is in `answer_text`. `members_from_index` (300): no "<number>. SHRI …:" line in the text, so `members` are the index's names, not names as printed. `answered_by` is null where no bracketed name was found.

**Access.** Plain `curl` with its default User-Agent, at most one request a second, every response cached under `.cache/` (gitignored), stop on HTTP 403 or 429.

## Member names (issue #12)

**Official list.** The Rajya Sabha "List of Members" page, <https://sansad.in/rs/members> (tabs "Sitting Members" and "All Members"), loads its rows from `https://sansad.in/api_rs/member/sitting-members?…&mpFlag=1` (sitting, 244 on 2026-12-24) and `…&mpFlag=0` (former, 2,313). `data/parliament/members-official.json` keeps, as returned, `mpsno`, `name` ("Dharmar, Shri R."), party code, state, term and its dates for every sitting member and every former member whose last term overlaps session 267; no contact details. The API gives one term per member, the latest, so members re-elected in 2026 show their 2026 term (each such member we match has `termCount` > 1).

**Alias table.** `data/parliament/member-aliases.json` maps each of the 641 spellings in `members` to member numbers: 566 `exact` (same letters once honorifics, dots and spaces are dropped), 10 `split` (several names on one printed line), and 54 reviewed by hand (`typo`, `variant`, `wrapped`), each with its reason; for typos the reason cites the index's name for the same question. 11 spellings stay unmatched and are listed: question text and stray marks picked up as names, and "BALBIR SINGH" (RS-267-U1216, index name only; the list has "Singh, Shri Sant Balbir" but no Balbir Singh). Records get `member_ids` (one list per `members` entry, `[]` if unmatched) and `members_unmatched`; `members` stays as printed. `python -m civic_ingest member-ids` re-applies the table without downloading.

**Ministry.** `ministry` is the index's. In 379 records the answer sheet prints another ministry in both its `MINISTRY OF …` header and its `Will the Minister of …` line (132 of them railway questions indexed under Electronics and Information Technology); listed in the pull request for this issue, not changed.
