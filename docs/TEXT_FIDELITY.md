# Text fidelity: word spacing in Rajya Sabha answers (issue #10)

Measured on 2026-12-24 with session 267 (4,371 records), from the cached Part-I PDFs. The Debates Disclaimer asks for "faithful verbatim reproduction", so the text shown as verbatim must have the words and the spaces between them that the page prints.

## The problem

The ingest took pypdf's layout-mode text. Layout mode lays characters out on a fixed character grid. That loses spaces narrower than one grid cell and adds spaces where a word's letters are spread out. RS-267-S79 came out as "(a)to (c)A Statement  islaidon the Table ofthe House." where the page prints "(a) to (c) A Statement is laid on the Table of the House.". Layout mode also splits words: "e                 -JP" for "e-JP", "eac h" for "each", "1         st" for a superscript "1st", "Annexure -A" for "Annexure-A".

## Detector (`glued_words` in `rajya_sabha.py`)

- A word is a run of letters. It counts as glued if it is not an English word but splits into two or more English words, at least one of them a short function word (of, the, in, to, is, and, for, by, …): "ofthe", "islaidon", "theMinister", "detailsof".
- The word list is [wordfreq](https://github.com/rspeer/wordfreq) 3.1.1 (Apache-2.0 code, CC-BY-SA data, pinned), English, Zipf scale. A part counts as a word at Zipf ≥ 3.0 (about once per million words). A whole token counts as a real word at Zipf ≥ 1.0. For tokens made only of function words the bar is 3.5, because web text makes "ofthe" (3.3) common while "into" (6.1) and "onto" (4.8) stay well above it.
- Not counted: Titlecase tokens (names such as "Andaman"), acronym plurals ("ASHAs", "ITIs"), and a reviewed list of tokens printed as one word (`NOT_GLUED`, below).
- Also counted: two or more two-decimal numbers run together, as when table cells merge ("1.321.930.00" for the printed cells 1.32 / 1.93 / 0.00).
- How it was tuned: the first version, which allowed any split into common words, flagged 4,289 records, nearly all wrongly ("rajya", "odisha", "nagaland"). Each rule above was added after reading the top 100–400 detections. What it misses: glue made only of content words ("healthcareservices" is caught only if a function word is part of it), Titlecase glue ("Statementis"), and spacing errors that are not glue (a space inside a word, such as "17/0 3/2025").

## Counts on the whole session (same detector for every column)

| Extractor | records with glued words | detections | records with one of the issue's 9 pairs (`\b(ofthe\|inthe\|…\|bythe)\b`, any case) | " ." / " ," / " )" style spaces before closing punctuation | ordinal split "1 st" |
|---|---|---|---|---|---|
| pypdf layout (before) | 546 | 3,655 | 156 | 2,728 | 15 |
| pypdf plain | 196 | 505 | 6 | 2,917 | 20 |
| pdfplumber, layout=True, x_tolerance=1.5 | 182 | 335 | 6 | 1,903 | 7 |
| **layout + plain-mode spacing (chosen)** | **200** | **571** | **6** | **2,670** | **5** |

The issue's count of 110 came from a substring search whose exact form is not recorded. The 156 above uses whole words in any case.

## Alternatives tried on the sample

**Sample.** These records were checked: the 6 golden records, RS-267-S79, and 50 records drawn with `random.Random(10).sample` from the 4,096 records not yet flagged `has_unreliable_text`. The 50 are U1016 U463 U87 S261 U2380 U716 U934 U2929 U2033 U1030 U925 U3303 U1390 U271 U3560 U1108 U400 U1861 U3515 U3712 U406 U2975 U2815 U671 U2145 U3119 U3571 U1816 U672 U2630 U543 U3665 U1105 S157 U2600 U1823 U2297 U3117 U3598 U2637 U3201 U624 U516 U771 U13 U328 U2004 U2516 U3944 U2621.

**Method.** I ran each extractor over the whole session through the same ingest, changing only the page-text function. For each sample record, the extractors' texts were aligned character by character with whitespace ignored. Every point where the extractors disagree on whether a space falls between two characters was rendered as a crop of the page at 150 dpi (pdfplumber). I then judged from the image whether the page has a space there. Where all extractors agreed, I took the agreement as correct and did not check it, so an error common to every extractor would not show up this way. Disagreements caused only by alignment at line ends were excluded, as were points inside multi-line table header cells, which have no single reading order.

**Results** (records with at least one spacing error at a judged point, of 57):

| Extractor | records wrong | what goes wrong |
|---|---|---|
| pypdf layout (before) | 25 | glue ("islaidon", "HOUSINGAND"), split words ("e -JP", "Annexure -A", "1 st", "with in th ree"), merged table numbers (S261) |
| pypdf plain | 1 (U716) | spaces where the font changes ("Annexure .", "(CETPs )", "7 th"). Plain mode also reads some pages out of order: the answer line before "ANSWER" (S79), names merged across lines. Records whose members come from the index rise from 302 to 419. |
| pdfplumber x_tolerance=1.0 | 3 (S14, U87, U543) | letter-spaced words ("P r o c u r e m e n t", "A ndhra"), "MIN ISTRY" |
| pdfplumber x_tolerance=1.5 | 2 (U87, U543) | "A ndhra" etc. in every row of U87's table (190 points), "MIN ISTRY". It also changes `has_unextracted_page` (76 → 59) and other text-derived fields. |
| **layout + plain spacing (chosen)** | **3 (U716, U1823, S261)** | U716 "(DGC) have" (page: "(DGC)have"). U1823 "ANSWERED ON 17/0        3/2025" (a layout split that plain mode does not fix, because the line could not be matched). S261 merged table numbers, which are now detected, so the record is flagged. |

Per-question item PDFs (`source.item_pdf_url`) were not tried. SOURCES.md records that for U4000 their pages extract to the same text as the daily PDF, so they would have the same layout-mode spacing.

## Chosen method

The chosen method keeps pypdf layout mode, which gives the reading order, the lines and the table columns, so every structural field stays as it was. Then `respace()` takes the word breaks from plain mode, line by line:

1. Each layout line, with its whitespace removed, is looked up in the page's plain text, also with whitespace removed. Where it is found, and every match agrees, the line follows plain mode's word breaks. A space is inserted where plain mode has one. A layout gap is removed where plain mode has none, except a gap of two or more spaces between two digits, so table columns of numbers stay apart.
2. Plain mode's own artefacts are not copied. No space is inserted before closing punctuation (including U+037E, a Greek question mark printed as ";"), after opening punctuation, or between a digit and st/nd/rd/th.
3. A line that cannot be matched as a whole is matched word by word, and only gets spaces inserted.

Only spaces change. No other character is added, removed or moved.

The method was picked because it is the only one that removes the glue without changing reading order or structure. On the sample it has fewer errors than layout mode (3 records against 25), and its errors are of a kind the flag catches or that are rare. Plain mode and pdfplumber did as well or better on spacing alone, but each changes the reading order or splits whole tables letter by letter.

## Result (`python -m civic_ingest rajya-sabha --session 267`, byte-identical on two runs from cache)

- Records: 4,371 (unchanged).
- `has_unreliable_text`: 275 → 446. All 275 stay flagged. 171 are newly flagged for `glued_words` only. Records whose text the site shows and that contain detected glue: 502 (3,389 detections) → 0.
- New field `unreliable_reasons` on every flagged record: `hindi` 117, `garbled` 163, `ocr` 72, `layout_failed` 31, `glued_words` 200. A record can have more than one.
- Other fields that change, all because they are read from the text: `question_text` in 689 records and `answer_text` in 1,372 (spacing only); `members` in 23 ("SHRI JAVEDALI KHAN" → "SHRI JAVED ALI KHAN"); `answered_by` in 40 ("SMT. ANUPRIYAPATEL" → "SMT. ANUPRIYA PATEL"); `members_from_index` 302 → 300. No other field changes. No source, credit or count field changes.

## Reviewed: tokens printed as one word (`NOT_GLUED`)

The detector flags these, but the page prints each as one word. Each was checked on a crop of one occurrence. The list is case-sensitive, so lower-case glue of the same letters is still caught.

| Token | Record checked | Printed |
|---|---|---|
| TOKHAN | U50 | "(SHRI TOKHAN SAHU)" |
| AWAS | U620 | "PRADHAN MANTRI AWAS YOJANA" |
| NoBroker | U3252 | table cell "NoBroker" |
| inStem | U446 | "DBT-inStem," |
| NOOR | S16 | "…USAM B. NOOR:" |
| BEAS | U1634 | "TO BEAS" |
| LeadIT | U1669 | "(LeadIT)" |
| CITIIS | U1823 | "CITIIS Programme" |
| ALEAP | U2441 | "(ALEAP)" |
| FoundIt, FOUNDIT | U1695 | "… AND FOUNDIT" |
| mechanisations | S239 | "mechanisations and innov…" |
| IntelliSmart | U1272 | table cell "IntelliSmart" |
| InnoFest | U1620 | "InnoFest Programme" |
| ChipIN | S361 | "ChipIN Centre" |
| PRAYAS | U556 | "(PRAYAS)" |
| NELLOR | U712 | "SPS NELLOR" |
| ACARE | U2326 | "(ACARE)" |
| AHELP | U3527 | "(AHELP)" |
| ASIS | U531 | "ASIS ELEKTRO…" |
| ATAS | U3950 | "(ATAS)" |
| ITSSO | U2227 | "(ITSSO)" |
| SAMAON | U2127 | "GHS SAMAON" |
| ASION | S267 | "ASION HOCKEY G…" (cut off in the cell) |
| inititatives | U2033 | "various inititatives" (misspelt on the page) |
| antidysentrica | U2724 | "…larrhena antidysentrica" |

Checked and left flagged: "onland", "AllIndia" and "arear" are printed that way where I looked, but they could be real glue elsewhere. "ITAT" could not be located on its page. No text correction was made (`CORRECTIONS` is still empty).

## Known limitations

- The detector is a lower bound: it does not see glue made only of content words, Titlecase glue, or extra spaces inside a word. In the sample the shown text still has two such errors ("(DGC) have" in U716, "17/0        3/2025" in U1823).
- Points where every extractor agrees were not checked against the page.
- Tables keep the earlier limits (`has_unextracted_table`). Merged numbers are flagged only when they have two decimals.
