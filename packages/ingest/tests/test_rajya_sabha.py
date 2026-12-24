"""Rajya Sabha ingest: parsing helpers, checks, and golden records.

Golden fixtures (tests/fixtures/rs267/<id>.txt) are the extracted text of each
page of the record in the daily Part-I PDF (pypdf layout mode, word spaces from
plain mode: _layout_text), pages separated by form feeds, page-number line
included. Each was compared by eye with the PDF page; see GOLDEN below.
"""

import json
from pathlib import Path

import pytest

from civic_ingest.rajya_sabha import (
    answered_by,
    build_record,
    check,
    clean,
    credit,
    glued_words,
    has_own_number,
    index_shift,
    ministry_from_sheet,
    misaligned,
    own_sheet,
    page_body,
    page_number,
    parse_cover,
    printed_members,
    respace,
    split_text,
)

ROOT = Path(__file__).parents[3]
FIXTURES = Path(__file__).parent / "fixtures/rs267"

COVER_3_FEB = (
    "Vol. 267                                    Monday,  \n"
    "No.1                                         03 rd  February, 2025 \n"
    "                 14 Magha, 1946 (Saka)  \n \nPARLIAMENTARY DEBATES \n \n"
    "RAJYA SABHA  \nOFFICIAL REPORT (FLOOR, HINDI & ENGLISH VERSIONS) \n(PART-I) \n"
)
COVER_4_APR = (
    "Vol. 267                                     Friday,  \n"
    "No. 24                                      04th  April, 2025 \n"
    "               14, chaitra 1946 (Saka) \n \nPARLIAMENTARY DEBATES \n \n"
    "RAJYA SABHA  \nOFFICIAL REPORT (FLOOR, HINDI & ENGLISH VERSIONS) \n(PART-I) \n"
)


def test_cover_gives_vol_and_no():
    assert parse_cover(COVER_3_FEB, 267, "2025-02-03") == (267, 1)
    assert parse_cover(COVER_4_APR, 267, "2025-04-04") == (267, 24)


def test_cover_vol_correction_applies_only_as_recorded():
    cover = COVER_4_APR.replace("Vol. 267", "Vol. 266").replace("04th  April", "17th  March")
    assert parse_cover(cover, 267, "2025-03-17") == (267, 24)
    with pytest.raises(ValueError, match="correction expects 266"):
        parse_cover(cover.replace("Vol. 266", "Vol. 265"), 267, "2025-03-17")


def test_cover_for_another_day_or_report_fails():
    with pytest.raises(ValueError, match="date does not match"):
        parse_cover(COVER_4_APR, 267, "2025-04-03")
    with pytest.raises(ValueError, match="PART-I"):
        parse_cover(COVER_4_APR.replace("(PART-I)", "(PART-II)"), 267, "2025-04-04")
    with pytest.raises(ValueError, match="not session 268"):
        parse_cover(COVER_4_APR, 268, "2025-04-04")


def test_page_number_is_the_last_line_only():
    assert page_number("1 \nGOVERNMENT OF INDIA \ntext \n2 ") == (2, "1 \nGOVERNMENT OF INDIA \ntext ")
    assert page_number("WRITTEN ANSWERS TO STARRED QUESTIONS \n") == (None, "WRITTEN ANSWERS TO STARRED QUESTIONS \n")


def test_split_members_minister():
    text = clean(
        "RAJYA SABHA \nSTARRED QUESTION NO. *361 \n\n*361.     SHRI P. WILSON: \n\n"
        "Will the Minister be pleased to state: \n\nANSWER \n\nMINISTER FOR X  \n"
        "(SHRI ASHWINI VAISHNAW) \n\n(a) to (c):    A Statement is laid. "
    )
    question, answer = split_text(text)
    assert question.endswith("Will the Minister be pleased to state:")
    assert answer.startswith("MINISTER FOR X")
    assert printed_members(question, "361") == ["SHRI P. WILSON"]
    assert answered_by(answer) == "SHRI ASHWINI VAISHNAW"
    assert printed_members("346 #  MS. INDU BALA GOSWAMI: \n", "346") == ["MS. INDU BALA GOSWAMI"]
    assert answered_by("MINISTER \n(SHRI JYOTIRADITYA M.\nSCINDIA)\n") == "SHRI JYOTIRADITYA M. SCINDIA"
    assert split_text("no answer line here") is None


def test_respace_adds_plain_mode_spaces_only():
    layout = "   (a)to (c)A Statement  islaidon the Table ofthe House.\n\n   ANSWER"
    plain = "ANSWER\n(a) to (c) A Statement is laid on the Table of the House.\n34"
    assert respace(layout, plain) == (
        "   (a) to (c) A Statement  is laid on the Table of the House.\n\n   ANSWER"
    )
    # Gaps plain mode does not have are removed, except between numbers.
    assert respace("The e       -JP and eac h 1 st", "The e-JP and each 1st") == "The e-JP and each 1st"
    assert respace("1.32  1.930.00", "1.32 1.93 0.00") == "1.32  1.93 0.00"
    assert respace("Total  1.32  1.93", "Total1.321.93") == "Total1.32  1.93"
    # Plain mode's spaces at font changes and before superscripts are not taken.
    assert respace("at Annexure. in the 7th round (ODF)", "at Annexure . in the 7 th round ( ODF )") == (
        "at Annexure. in the 7th round (ODF)"
    )
    # A line plain mode reads in another order is matched word by word.
    assert respace("Col1  Col2 1.930.00", "1.93 0.00 Col2 Col1") == "Col1  Col2 1.93 0.00"
    # Found twice with different spacing: ambiguous, kept.
    assert respace("ab", "a b ab") == "ab"


def test_glued_words():
    text = "(a)to (c)A Statement islaidon the Table ofthe House. theMinister detailsof"
    assert glued_words(text) == ["islaidon", "ofthe", "theMinister", "detailsof"]
    clean_text = "into within thereof cannot ASHAs ITIs Jharkhand Andaman eSanjeevani is laid on"
    assert glued_words(clean_text) == []
    assert glued_words("Total 1.321.930.00 on 04.03.2025, 1.32 1.93") == ["1.321.930.00"]


def test_credit_fills_the_prescribed_form():
    assert credit(267, 24, "2025-04-04", 493, 495) == (
        "Reproduced from Parliamentary Debates, Rajya Sabha Official Report "
        "Session/Vol.267, No.24, Date 04.04.2025 from pg 493 to Pg 495"
    )


def _rec(rid, pages=(1, 2)):
    return {
        "id": rid,
        "date": "2025-04-04",
        "credit": credit(267, 24, "2025-04-04", *pages),
        "source": {"vol_or_session": 267, "no": 24, "pages": list(pages), "report_date": "2025-04-04"},
    }


def test_check_fails_on_duplicate_ids_wrong_count_and_bad_credit():
    check([_rec("RS-267-U1"), _rec("RS-267-U2")], 2)
    with pytest.raises(ValueError, match="duplicate ids"):
        check([_rec("RS-267-U1"), _rec("RS-267-U1")], 2)
    with pytest.raises(ValueError, match="expected 3 records"):
        check([_rec("RS-267-U1"), _rec("RS-267-U2")], 3)
    bad = _rec("RS-267-U3")
    bad["source"]["no"] = None
    with pytest.raises(ValueError, match="missing credit fields"):
        check([bad], 1)


# Hand-checked against the page images of each record's one-question PDF
# (`item_pdf_url`, the same pages as the daily Part-I PDF) on 2026-12-24.
# Snippets are compared with runs of whitespace collapsed (layout spacing).
GOLDEN = {
    "RS-267-U4000": {
        "members": ["SHRI YERRAM VENKATA SUBBA REDDY"],
        "answered_by": "SHRI PABITRA MARGHERITA",
        "credit_tail": "No.24, Date 04.04.2025 from pg 493 to Pg 495",
        "question": ["4000. SHRI YERRAM VENKATA SUBBA REDDY:", "(d) the budget allocated for 2023-24 for above schemes and expenditure made so far, scheme-wise?"],
        "answer": ["(a): The total number of artisans registered under Pahchaan initiative in the country", "Raw Material Supply Scheme 160.00 159.72", "66,103"],
        "flags": {"has_unextracted_table"},
    },
    "RS-267-U344": {
        "members": ["SHRI SANJAY SETH"],
        "answered_by": "SHRI GAJENDRA SINGH SHEKHAWAT",
        "credit_tail": "No.3, Date 06.02.2025 from pg 154 to Pg 156",
        "question": ["344. SHRI SANJAY SETH:", "Will the Minister of CULTURE be pleased to state:", "if so, the details thereof?"],
        "answer": ["THE MINISTER OF CULTURE AND TOURISM", "5. 2023-24 65.54 65.54", "the same is taken up under the central protection."],
        "flags": {"has_unextracted_table"},
    },
    "RS-267-S14": {
        "members": ["SHRI MAYANKBHAI JAYDEVBHAI NAYAK"],
        "answered_by": "Shri Kinjarapu Rammohan Naidu",
        "credit_tail": "No.1, Date 03.02.2025 from pg 107 to Pg 108",
        "question": ["*14. SHRI MAYANKBHAI JAYDEVBHAI NAYAK", "(c) if so, the details thereof?"],
        "answer": ["(a) to (c): A Statement is laid on the Table of the House.", "Shravasti Airports respectively."],
        "flags": set(),
    },
    "RS-267-S151": {
        "members": ["SHRI SANJAY SETH"],
        "answered_by": "SHRI JYOTIRADITYA M. SCINDIA",
        # Set for 13 March, laid and printed in the 17 March report (BOUND_IN).
        "credit_tail": "No.11, Date 17.03.2025 from pg 863 to Pg 865",
        "question": ["151 SHRI SANJAY SETH:", "5G SERVICES IN THE COUNTRY"],
        "answer": ["presently it is available in 99.6% of the districts in the country", "use cases."],
        "flags": {"has_unextracted_page", "has_unextracted_table"},  # p. 863 is the title page
    },
    "RS-267-S361": {
        "members": ["SHRI P. WILSON"],
        "answered_by": "SHRI ASHWINI VAISHNAW",
        "credit_tail": "No.24, Date 04.04.2025 from pg 1 to Pg 5",
        "question": ["*361. SHRI P. WILSON:", "Electronics Manufacturing Clusters (EMC 2.0) Scheme, if so, the details and locations thereof?"],
        # The page prints a superscript "1st"; layout mode alone gave "1         st".
        "answer": ["5 semiconductor units with cumulative investment of Rs 1.52 Lakh Crore have been approved under the Semicon India Programme.", "Notified on 1st April 2020 to provide financial incentive of 25%"],
        "flags": set(),
    },
    # A scan: its OCR layer reads "SHRI PANKAJ HA DHA" where the page prints
    # "(SHRI PANKAJ CHAUDHARY)", so the record must be flagged, not trusted.
    "RS-267-U237": {
        "members": ["SHRI JAVED ALI KHAN", "SHRI RAMJI LAL SUMAN"],
        "answered_by": None,
        "credit_tail": "No.2, Date 04.02.2025 from pg 355 to Pg 355",
        "question": [],
        "answer": [],
        "flags": {"has_ocr_text", "has_unreliable_text"},
        "reasons": ["ocr"],
    },
}
FLAGS = {"has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_misaligned_text", "has_unreliable_text"}


def _norm(s):
    return " ".join(s.split())


def _from_fixture(rid):
    fx = json.loads((FIXTURES / f"{rid}.json").read_text())
    pages = (FIXTURES / f"{rid}.txt").read_text(encoding="utf-8").split("\f")
    first = int(fx["index"]["pageNoFromTo"].split("-")[0])
    text = clean("\n".join(page_body(t, first + k) for k, t in enumerate(pages)))
    known = sorted({r["ministry_index"] for r in _committed()[1].values()})
    return build_record(fx["index"], text, fx["report"], fx["flags"], known)


def _committed():
    meta = json.loads((ROOT / "data/parliament/questions.json").read_text())
    out = {}
    for shard in meta["shards"]:
        for r in json.loads((ROOT / "data/parliament" / shard["path"]).read_text())["records"]:
            out[r["id"]] = r
    return meta, out


@pytest.mark.parametrize("rid", sorted(GOLDEN))
def test_golden_record(rid):
    g, rec = GOLDEN[rid], _from_fixture(rid)
    assert rec["members"] == g["members"]
    assert rec["answered_by"] == g["answered_by"]
    assert rec["credit"].endswith(g["credit_tail"])
    for s in g["question"]:
        assert _norm(s) in _norm(rec["question_text"])
    for s in g["answer"]:
        assert _norm(s) in _norm(rec["answer_text"])
    assert {k for k in rec if k in FLAGS} == g["flags"]
    assert rec.get("unreliable_reasons", []) == g.get("reasons", [])
    # The committed data holds exactly what the fixture pages produce.
    assert _committed()[1][rid] == rec


def test_text_shown_as_verbatim_has_no_glued_words():
    """Records whose text the site shows (no has_unreliable_text) must not
    contain words run together; flagged records say why."""
    _, records = _committed()
    shown = [r for r in records.values() if not r.get("has_unreliable_text")]
    glued = {r["id"]: g for r in shown if (g := glued_words(r["question_text"] + "\n" + r["answer_text"]))}
    assert glued == {}
    for r in records.values():
        assert bool(r.get("has_unreliable_text")) == bool(r.get("unreliable_reasons"))


def test_committed_data_matches_index_and_credit_rules():
    meta, records = _committed()
    assert meta["meta"]["record_count"] == meta["meta"]["index_rows_count"] == len(records)
    assert sum(s["record_count"] for s in meta["shards"]) == len(records)
    check(list(records.values()), meta["meta"]["record_count"])


SHEET = """GOVERNMENT OF INDIA
MINISTRY OF {header}
RAJYA SABHA
UNSTARRED QUESTION NO. 595

595 SHRI PRAMOD TIWARI:

Will the Minister of {will} be pleased to state:

(a) whether..."""
KNOWN = ["ELECTRONICS AND INFORMATION TECHNOLOGY", "RAILWAYS", "SCIENCE AND TECHNOLOGY",
         "AYURVEDA, YOGA AND NATUROPATHY, UNANI, SIDDHA AND HOMOEOPATHY"]


@pytest.mark.parametrize(
    "header, will, number, expected",
    [
        ("RAILWAYS", "RAILWAYS", "595", "RAILWAYS"),  # header and Will agree: printed wins
        ("SCIENCE & TECHNOLOGY", "Science and Technology", "595", "SCIENCE AND TECHNOLOGY"),  # index spelling
        ("AYUSH", "AYUSH", "595", KNOWN[3]),
        ("RAILWAYS", "SCIENCE AND TECHNOLOGY", "595", KNOWN[0]),  # they disagree: index kept
        ("RAILWAYS", "FOOD", "595", KNOWN[0]),  # Will names no known ministry: index kept
        ("RAILWAYS", "RAILWAYS", "596", KNOWN[0]),  # another question's sheet: index kept
    ],
)
def test_ministry_from_sheet(header, will, number, expected):
    assert ministry_from_sheet(KNOWN[0], SHEET.format(header=header, will=will), number, KNOWN) == expected
    assert ministry_from_sheet(KNOWN[0], "no sheet here", number, KNOWN) == KNOWN[0]


def test_committed_ministry_is_the_sheet_rule_applied_to_the_index_value():
    _, records = _committed()
    known = sorted({r["ministry_index"] for r in records.values()})
    for r in records.values():
        assert r["ministry"] == ministry_from_sheet(r["ministry_index"], r["question_text"], r["number"], known), r["id"]


# Issue #20. The start of RS-267-U3415's text before the fix: its index pages
# (270-273) were the 2025-04-01 PDF's pages for Q3406.
U3415_BEFORE = """                                       GOVERNMENT OF INDLA
         MINISTRY  OF CONSUMER AFFAIRS. FOOD & PUBLIC  DISTRIBUTION
                    DEPARTMENT OF FOOD AND PUBLIC DISTRIBUTION

                                             RAJYA SABHA
                                 UNSTARRED QUESTION NO. 3406
                             TO BE ANSWERED ON IsT APRIL, 2025
                                 E-KYC OF MIGRANT WORKERS

3406 DR. ASHOK KUMAR MITTAL:

        Will  the Minister of Consumer Affairs,  Food and Public Distribution  be pleased to
state"""


@pytest.mark.parametrize(
    "text, number, answer_type, reasons, expected",
    [
        (U3415_BEFORE, "3415", "written", ["ocr"], True),  # another question's sheet
        (U3415_BEFORE, "3406", "written", ["ocr"], False),  # the same text is Q3406's own
        (SHEET.format(header="RAILWAYS", will="RAILWAYS"), "595", "written", [], False),
        ("UNSTARRED QUESTION NO. 1      820\n1820. SHRI TIRUCHI SIVA:", "1820", "written", [], False),
        ("QUESTION NO-1671\n#1671. SHRI SANDEEP KUMAR PATHAK", "1671", "written", [], False),
        # Own number present, but the text starts with another sheet.
        ("UNSTARRED QUESTION NO. 3363\n3363. SHRI A:\nUNSTARRED QUESTION NO. 3367\n3367. SHRI B:", "3367", "written", [], True),
        # An oral answer runs into the next question: fine.
        ("*14. SHRI A:\nsupplementaries\n*15. SHRI B:", "14", "oral", [], False),
        # Unreadable text says nothing about its number; empty text neither.
        ("/g42/g50/g57/g40", "1193", "written", ["garbled"], False),
        ("", "84", "written", [], False),
        # Continuation pages of another sheet: no number of its own.
        ("(c) the table below ...\nTotal 12.00", "3416", "written", [], True),
    ],
)
def test_misaligned(text, number, answer_type, reasons, expected):
    assert misaligned(text, number, answer_type, reasons) is expected


def _ix(n, pages, section="WRITTEN ANSWERS TO UNSTARRED QUESTIONS"):
    return {"questionNo": n, "questionType": "Unstarred", "pageNoFromTo": pages, "debateTitleSubject": section}


def test_index_shift_is_the_offset_most_written_sheets_share():
    ixs = [_ix("1", "10-11"), _ix("2", "12-12"), _ix("3", "13-15"), _ix("9", "1-5", "ORAL ANSWERS TO QUESTIONS")]
    sheets = {("unstarred", "1"): 31, ("unstarred", "2"): 33, ("unstarred", "3"): 37, ("unstarred", "9"): 2}
    assert index_shift(ixs, sheets) == 21  # 3 is off by 24 (say, a scan) and 9 is oral: outvoted / ignored
    assert index_shift(ixs, {("unstarred", "1"): 10, ("unstarred", "2"): 12}) == 0
    assert index_shift(ixs, {("unstarred", "1"): 10, ("unstarred", "2"): 33}) == 0  # no majority
    assert index_shift(ixs, {("starred", "1"): 31, ("starred", "2"): 33}) == 0  # another kind's sheets


def test_own_sheet_needs_number_subject_and_a_clean_end():
    rec = {"number": "3415", "subject": "CSR activities in rural areas", "answer_text": "(a) ...",
           "question_text": "UNSTARRED QUESTION NO. 3415\nCSR activities in rural areas\n3415 Shri C. Ve. Shanmugam:"}
    nxt = "UNSTARRED QUESTION NO. 3416\n3416. SHRI X:"
    day = {"3414", "3415", "3416"}
    assert own_sheet(rec, nxt, day)
    assert own_sheet(rec, None, day)  # the last page of the PDF
    assert own_sheet(rec, "WRITTEN ANSWERS TO STARRED QUESTIONS", day)  # a section title
    assert not own_sheet(rec, "Annexure-II, Unstarred Question No. 3415 (continued)", day)  # it goes on
    assert not own_sheet({**rec, "subject": "E-KYC of migrant workers"}, nxt, day)
    assert not own_sheet({**rec, "answer_text": "UNSTARRED QUESTION NO. 3416"}, nxt, day)
    assert not own_sheet({**rec, "question_text": U3415_BEFORE}, nxt, day)


def test_committed_text_is_each_records_own_or_flagged():
    """Shown text is never another question's; re-sliced text is the record's
    own sheet, and its credit names the pages it came from."""
    _, records = _committed()
    for r in records.values():
        text = r["question_text"] + "\n" + r["answer_text"]
        if not r.get("has_misaligned_text"):
            assert not misaligned(text, r["number"], r["answer_type"], r.get("unreliable_reasons", [])), r["id"]
        else:
            assert "misaligned" in r["unreliable_reasons"] and r["answered_by"] is None, r["id"]
        if "pages_index" in r["source"]:
            assert has_own_number(text, r["number"]) and not r.get("has_misaligned_text"), r["id"]
            assert r["credit"].endswith(f"from pg {r['source']['pages'][0]} to Pg {r['source']['pages'][1]}")
    u3415 = records["RS-267-U3415"]
    assert "3406" not in u3415["question_text"]
