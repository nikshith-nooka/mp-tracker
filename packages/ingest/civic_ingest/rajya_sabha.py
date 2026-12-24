"""Rajya Sabha questions and answers, verbatim from the Official Report (Part-I).

Source (see docs/SOURCES.md): for each sitting day the Rajya Sabha publishes
"PARLIAMENTARY DEBATES, RAJYA SABHA, OFFICIAL REPORT (PART-I)", a PDF of the
oral answers (with supplementaries) and written answers to questions. Its cover
gives Vol. and No.; each page carries its printed page number at the foot. The
Debates archive index (rsdebate) lists every question with its printed page
range in that PDF. This module joins the two:

    index record (number, kind, date, pages)  ->  pages of that day's Part-I PDF

Text is pypdf's layout-mode extraction of those pages (it keeps the reading
order and table columns; the default mode put some "ANSWER" lines before the
question). The only changes made to it are layout, never wording: the printed
page-number line at the foot of each page is dropped, trailing spaces are
stripped, the common left indent is removed, runs of blank lines become one,
and leading/trailing blank lines are trimmed. Anything else must go in
CORRECTIONS, reviewed.
"""

import datetime
import hashlib
import json
import logging
import re
import subprocess
import sys
import textwrap
import time
import urllib.parse
from pathlib import Path

from pypdf import PdfReader

INDEX_API = "https://integration.rajyasabha.digital/rsdebate/api/restv4/fetch/all"
DATE_WISE_API = "https://sansad.in/api_rs/debate/date-wise-debate"
SOURCE_INDEX_PAGE = "https://sansad.in/rs/debates/officials"
SOURCE_NAME = "Parliamentary Debates, Rajya Sabha, Official Report (Part-I)"
DISCLAIMER_URL = "https://sansad.in/uploads/Disclaimer_RSD_FV_ENGLISH_6720645cc7.pdf"
DISCLAIMER_SHA256 = "8f0ceac033cb6d9500b7955884f62766b8e2e0de0fb9b97513d90b2d70a1080b"
# Verbatim from the Disclaimer PDF.
CREDIT_TEMPLATE = (
    '"Reproduced from Parliamentary Debates, Rajya Sabha Official Report '
    'Session/Vol.____, No.____,Date_________from pg ___ to Pg ___"'
)
PART_ONE = "Part-1 Questions and Answers"  # fileVersion in the date-wise listing
# debateTitleSubject in the index -> how the question was answered.
ANSWER_TYPE = {
    "ORAL ANSWERS TO QUESTIONS": "oral",
    "WRITTEN ANSWERS TO STARRED QUESTIONS": "written",
    "WRITTEN ANSWERS TO UNSTARRED QUESTIONS": "written",
}

# Answer dates with no Part-I of their own: the date-wise listing returns [] for
# 13/3/2025, and the 17 March Part-I contents list "Written Answers to Starred
# and Unstarred Questions Set for the 13 th March, 2024 (English Version)
# 863 -1264" ("2024" sic). Page 863's footnote: "The sitting of the Rajya
# Sabha on Thursday, 13th March, 2025 was adjourned on account of interruption.
# Answers to Questions put down in the lists for that day were laid on the
# Table of the House on Monday,17nd March, 2025". The credit names that report.
BOUND_IN = {"2025-03-13": "2025-03-17"}

# Reviewed fixes to a cover's Vol.: {report date: (as printed, corrected, why)}.
COVER_CORRECTIONS = {
    "2025-03-17": (
        266,
        267,
        "cover prints 'Vol. 266' but No.11 of 17 March 2025 is in session 267 "
        "(31 Jan-4 Apr 2025); the 12 March cover reads 'Vol. 267 No. 10'",
    ),
}

# Reviewed fixes to extracted text: {record id: [(extracted, corrected, why)]}.
# Empty: no fix has been needed so far.
CORRECTIONS: dict[str, list[tuple[str, str, str]]] = {}

# Text pypdf does not extract faithfully. Hindi: legacy-font pages come out as
# control characters or Latin-extended letters, and even Unicode Devanagari
# loses or swaps vowel signs. Fonts without a ToUnicode map: glyph names
# ("/g42/g50/g57", "/0/1/2/3") in plain mode, nothing in layout mode. Records
# with any of these are flagged so the site sends readers to the PDF instead
# of showing the text as verbatim.
UNRELIABLE = re.compile(r"[\u0900-\u097f\u0100-\u024f\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]|(?:/g?\d+){3,}")

_last_request = 0.0
sys.setrecursionlimit(20_000)  # pypdf's layout mode recurses per nested q/Q


def fetch(url: str, path: Path) -> Path:
    """Download url to path once (cached), at most one request a second.

    Plain curl with its default User-Agent (system TLS trust store). Stops on
    403/429 rather than retrying; any other non-200 raises.
    """
    global _last_request
    if path.exists():
        return path
    time.sleep(max(0.0, _last_request + 1.0 - time.monotonic()))
    _last_request = time.monotonic()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    code = subprocess.run(
        ["curl", "-sS", "-o", str(tmp), "-w", "%{http_code}", "--max-time", "900", url],
        capture_output=True, text=True, check=True,
    ).stdout
    if code in ("403", "429"):
        raise SystemExit(f"stopping: HTTP {code} from {url}")
    if code != "200":
        raise ValueError(f"HTTP {code} from {url}")
    tmp.rename(path)
    return path


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch_index(session: int, cache: Path) -> tuple[list[dict], int]:
    """All Part 1 (Question and Answer) index records of a session, and the
    index's own rowsCount."""
    records, total, start = [], None, 0
    while total is None or start < total:
        q = urllib.parse.urlencode(
            {"start": start, "rows": 500, "collectionId": 1, "sessionNo": f"({session})"}
        )
        page = json.loads(fetch(f"{INDEX_API}?{q}", cache / f"index-{session}-{start:05d}.json").read_text())
        total = int(page["rowsCount"])
        records += page["records"]
        start += 500
    ids = [r["resourceId"] for r in records]
    if len(ids) != total or len(set(ids)) != total:
        raise ValueError(f"index: rowsCount {total}, got {len(ids)} records, {len(set(ids))} unique")
    return records, total


def part_one_url(session: int, date: str, cache: Path) -> str:
    d = datetime.date.fromisoformat(date)
    q = urllib.parse.urlencode(
        {"sessionNo": session, "date": f"{d.day}/{d.month}/{d.year}", "locale": "en"}
    )
    listing = json.loads(fetch(f"{DATE_WISE_API}?{q}", cache / f"datewise-{session}-{date}.json").read_text())
    urls = [f["fileUrl"] for day in listing for f in day["fileDetail"] if f["fileVersion"] == PART_ONE]
    if len(urls) != 1:
        raise ValueError(f"{date}: expected one {PART_ONE!r} PDF, got {urls}")
    return urllib.parse.quote(urls[0], safe=":/?&=%")  # some names have spaces


def parse_cover(text: str, session: int, date: str) -> tuple[int, int]:
    """(Vol., No.) from page 1 of a Part-I PDF, after checking it is that report.
    A Vol. in COVER_CORRECTIONS is replaced, only if printed as recorded there."""
    for must in ("PARLIAMENTARY DEBATES", "RAJYA SABHA", "OFFICIAL REPORT", "(PART-I)"):
        if must not in text:
            raise ValueError(f"{date}: cover lacks {must!r}")
    m_vol, m_no = re.search(r"Vol\.\s*(\d+)", text), re.search(r"No\.\s*(\d+)", text)
    vol = int(m_vol[1]) if m_vol else None
    if date in COVER_CORRECTIONS:
        printed, corrected, _why = COVER_CORRECTIONS[date]
        if vol != printed:
            raise ValueError(f"{date}: cover Vol. is {vol}, correction expects {printed}")
        vol = corrected
    if not (vol and m_no) or vol != session:
        raise ValueError(f"{date}: cover Vol./No. not found or not session {session}")
    d = datetime.date.fromisoformat(date)
    if not re.search(rf"\b0?{d.day}\s*(st|nd|rd|th)?\s+{d.strftime('%B')},?\s+{d.year}", text):
        raise ValueError(f"{date}: cover date does not match")
    return vol, int(m_no[1])


def page_number(text: str) -> tuple[int | None, str]:
    """(printed page number, text without that last line); (None, text) if the
    page has no number at its foot (covers, section title pages)."""
    lines = text.rstrip().splitlines()
    if lines and lines[-1].strip().isdigit():
        return int(lines[-1].strip()), "\n".join(lines[:-1])
    return None, text


def page_body(text: str, n: int) -> str:
    """Page text without its foot line when that line is the printed number n."""
    foot, body = page_number(text)
    return body if foot == n else text


class _Warnings(logging.Handler):
    def __init__(self):
        super().__init__()
        self.messages = []

    def emit(self, record):
        self.messages.append(record.getMessage())


def _layout_text(page) -> tuple[str, bool]:
    """Layout-mode text, or plain text (False) when layout mode fails or warns
    that it dropped rotated text."""
    seen = _Warnings()
    logging.getLogger("pypdf").addHandler(seen)
    try:
        text = page.extract_text(extraction_mode="layout")
    except RecursionError:  # pypdf's layout mode on deeply nested pages
        return page.extract_text(), False
    finally:
        logging.getLogger("pypdf").removeHandler(seen)
    if any("Rotated text" in m for m in seen.messages):
        return page.extract_text(), False
    return text, True


def printed_pages(reader: PdfReader, wanted: set[int]) -> dict[int, tuple[int, str, bool]]:
    """{printed page number: (PDF page index, text without its page-number line,
    whether layout mode worked)} for the wanted pages.

    Every page whose foot carries a number must sit at index = number + one
    constant offset; anything else raises. Pages without a readable number
    (section title pages, some scanned or table pages) take their place in that
    sequence and keep all their text.
    """
    texts, offsets = [], set()  # (printed number or None, page)
    for i, page in enumerate(reader.pages):
        n, _ = page_number(page.extract_text())  # the foot is reliable in plain mode
        texts.append((n, page))
        if n is not None:
            offsets.add(i - n)
            if n >= max(wanted):
                break
    if len(offsets) != 1:
        raise ValueError(f"printed page numbers are not one run: offsets {sorted(offsets)}")
    offset = offsets.pop()
    found = {}
    for n in sorted(wanted):
        i = n + offset
        if not 0 <= i < len(texts):
            raise ValueError(f"printed page {n} is outside the PDF")
        text, layout_ok = _layout_text(texts[i][1])
        found[n] = (i, page_body(text, n), layout_ok)
    return found


def clean(text: str) -> str:
    """Layout only: trailing spaces, common indent, repeated blank lines."""
    text = textwrap.dedent("\n".join(line.rstrip() for line in text.splitlines()))
    return re.sub(r"\n{3,}", "\n\n", text).strip("\n")


_ANSWER = re.compile(r"\s*A\s*N\s*S\s*W\s*E\s*R\s*:?\s*", re.I)


def split_text(text: str) -> tuple[str, str] | None:
    """(question part, answer part) around the first line reading "ANSWER"."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if _ANSWER.fullmatch(line):
            return clean("\n".join(lines[:i])), clean("\n".join(lines[i + 1 :]))
    return None


def printed_members(question: str, number: str) -> list[str]:
    """Names on the "<number>. SHRI …:" line and the lines after it, up to the
    "Will the Minister …" line, as printed (runs of spaces from the layout
    become one)."""
    lines = question.splitlines()
    head = re.compile(rf"\s*\*?\s*{number}(?!\d)[\s.#):*]*([A-Za-z].*)?")
    for i, line in enumerate(lines):
        if m := head.fullmatch(line):
            names = []
            for part in [m[1] or "", *lines[i + 1 : i + 10]]:
                part = " ".join(part.split())
                if part.lower().startswith(("will", "(a)")) or len(names) == 8:
                    break
                if part:
                    names.append(part.rstrip(":;,").strip())
            return names
    return []


_NAME = re.compile(r"[(\[]([^()\[\]0-9:]{3,60})[)\]]")


def answered_by(answer: str) -> str | None:
    """The minister's name in ( ) or [ ] under the designation, as printed
    (line breaks inside it become spaces), looked for before the first "(a)"."""
    head = re.split(r"\n\s*\(a\)", answer)[0][:600]
    for m in _NAME.finditer(head):
        name = " ".join(m[1].split())
        if name.upper() != "INDEPENDENT CHARGE":
            return name
    return None


def _ops(page) -> bytes:
    """Content-stream bytes of a page and of the Form XObjects it draws."""
    contents = page.get_contents()  # an empty ContentStream is falsy: test for None
    data = [contents.get_data() if contents is not None else b""]
    xobjects = page["/Resources"].get_object().get("/XObject")
    for ref in (xobjects.get_object() if xobjects else {}).values():
        obj = ref.get_object()
        if obj.get("/Subtype") == "/Form":
            data.append(obj.get_data())
    return b"\n".join(data)


def page_flags(page, body: str) -> dict:
    """Ruled tables (drawn rectangles or many lines), pages whose kept text is
    (nearly) empty, pages whose plain text is garbled, and scanned pages whose
    text is an invisible OCR layer (text render mode 3)."""
    ops = _ops(page)
    rects, lines = len(re.findall(rb"\sre\s", ops)), len(re.findall(rb"\sl\s", ops))
    return {
        "table": rects >= 8 or lines >= 40,
        "no_text": len(body.strip()) < 20,
        "garbled": UNRELIABLE.search(page.extract_text()) is not None,
        "ocr": re.search(rb"(^|\s)3\s+Tr\b", ops) is not None,
    }


def credit(vol: int, no: int, date: str, first: int, last: int) -> str:
    d = datetime.date.fromisoformat(date)
    return (
        "Reproduced from Parliamentary Debates, Rajya Sabha Official Report "
        f"Session/Vol.{vol}, No.{no}, Date {d:%d.%m.%Y} from pg {first} to Pg {last}"
    )


def record_id(session: int, kind: str, number: str) -> str:
    return f"RS-{session}-{'S' if kind == 'starred' else 'U'}{number}"


def build_record(ix: dict, text: str, day: dict, flags: list[dict]) -> dict:
    """One output record from an index entry and the cleaned text of its pages."""
    kind = ix["questionType"].lower()
    number = ix["questionNo"]
    first, last = map(int, ix["pageNoFromTo"].split("-"))
    rid = record_id(ix["sessionNo"], kind, number)
    for extracted, corrected, _why in CORRECTIONS.get(rid, []):
        if text.count(extracted) != 1:
            raise ValueError(f"{rid}: correction target not found exactly once: {extracted!r}")
        text = text.replace(extracted, corrected)
    parts = split_text(text)
    question, answer = parts if parts else ("", text)
    rec = {
        "id": rid,
        "house": "RS",
        "session": ix["sessionNo"],
        "date": ix["date"],
        "kind": kind,
        "answer_type": ANSWER_TYPE[ix["debateTitleSubject"]],
        "number": number,
        "ministry": ix["ministry"][0],
        "subject": ix["title"],
        "members": printed_members(question, number) or ix["questionerName"],
        "answered_by": answered_by(answer),
        "question_text": question,
        "answer_text": answer,
        "source": {
            "pdf_url": day["pdf_url"],
            "pdf_sha256": day["pdf_sha256"],
            "vol_or_session": day["vol"],
            "no": day["no"],
            "pages": [first, last],
            "report_date": day["date"],
            "item_pdf_url": ix["files"][0],
        },
        "credit": credit(day["vol"], day["no"], day["date"], first, last),
    }
    if not printed_members(question, number):
        rec["members_from_index"] = True  # no "<number>. SHRI …:" line in the text
    if not parts:
        rec["split_failed"] = True  # no "ANSWER" line: whole text is in answer_text
    if any(f["table"] for f in flags):
        rec["has_unextracted_table"] = True
    if any(f["no_text"] for f in flags):
        rec["has_unextracted_page"] = True
    if any(f["ocr"] for f in flags):
        rec["has_ocr_text"] = True  # a scan; its OCR layer is not the printed text
    plain = any(f.get("plain") for f in flags)  # reading order not checked
    garbled = any(f.get("garbled") for f in flags)
    if UNRELIABLE.search(text) or rec.get("has_ocr_text") or plain or garbled:
        rec["has_unreliable_text"] = True
    return rec


def check(records: list[dict], expected: int) -> None:
    """Count, unique ids, credit fields."""
    ids = [r["id"] for r in records]
    if dupes := sorted({i for i in ids if ids.count(i) > 1}):
        raise ValueError(f"duplicate ids: {dupes[:10]}")
    if len(records) != expected:
        raise ValueError(f"expected {expected} records (index), got {len(records)}")
    for r in records:
        s = r["source"]
        if not (s["vol_or_session"] and s["no"] and s["report_date"] and len(s["pages"]) == 2 and r["credit"]):
            raise ValueError(f"{r['id']}: missing credit fields")
        if r["credit"] != credit(s["vol_or_session"], s["no"], s["report_date"], *s["pages"]):
            raise ValueError(f"{r['id']}: credit does not match its fields")


def ingest(session: int, cache: Path, fetched_on: str) -> dict:
    index, rows_count = fetch_index(session, cache)
    if unknown := {r["debateTitleSubject"] for r in index} - ANSWER_TYPE.keys():
        raise ValueError(f"index has unknown sections: {unknown}")
    by_report: dict[str, list[dict]] = {}
    for r in index:
        by_report.setdefault(BOUND_IN.get(r["date"], r["date"]), []).append(r)
    records, covers = [], {}
    for date in sorted(by_report):
        url = part_one_url(session, date, cache)
        pdf = fetch(url, cache / "pdf" / str(session) / f"{date}.pdf")
        reader = PdfReader(pdf)
        vol, no = parse_cover(reader.pages[0].extract_text(), session, date)
        day = {"pdf_url": url, "pdf_sha256": sha256(pdf), "vol": vol, "no": no, "date": date}
        covers.setdefault(no, []).append(date)
        wanted = set()
        for r in by_report[date]:
            a, b = map(int, r["pageNoFromTo"].split("-"))
            wanted |= set(range(a, b + 1))
        pages = printed_pages(reader, wanted)
        for r in sorted(by_report[date], key=lambda r: tuple(map(int, r["pageNoFromTo"].split("-")))):
            a, b = map(int, r["pageNoFromTo"].split("-"))
            text = clean("\n".join(pages[p][1] for p in range(a, b + 1)))
            flags = [
                page_flags(reader.pages[pages[p][0]], pages[p][1]) | {"plain": not pages[p][2]}
                for p in range(a, b + 1)
            ]
            records.append(build_record(r, text, day, flags))
        print(f"{date}: Vol.{vol} No.{no}, {len(by_report[date])} records", flush=True)
    check(records, rows_count)
    meta = {
        "source_name": SOURCE_NAME,
        "disclaimer_url": DISCLAIMER_URL,
        "disclaimer_sha256": DISCLAIMER_SHA256,
        "credit_template": CREDIT_TEMPLATE,
        "fetched_on": fetched_on,
        "session": session,
        "record_count": len(records),
        "source_index_url": SOURCE_INDEX_PAGE,
        "index_api": INDEX_API,
        "index_rows_count": rows_count,
        # No. is kept as each cover prints it; these covers print the same No.
        "cover_numbers_repeated": {str(n): d for n, d in covers.items() if len(d) > 1},
        "bound_in": BOUND_IN,
        "cover_corrections": {d: {"printed_vol": a, "vol": b, "why": w} for d, (a, b, w) in COVER_CORRECTIONS.items()},
    }
    return {"meta": meta, "records": records}

