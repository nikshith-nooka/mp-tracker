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
question), with word spaces taken from pypdf's plain mode (layout mode drops
some, "islaidon" where the page prints "is laid on", and adds others, "eac h";
see respace() and docs/TEXT_FIDELITY.md). The only changes made to it are
layout, never wording: spaces inside a line follow plain mode's word breaks
(inserted or removed, see respace()), the printed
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
from collections import Counter
from functools import cache
from pathlib import Path

from pypdf import PdfReader
from wordfreq import zipf_frequency

from .members import load_aliases, member_ids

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
HINDI = re.compile(r"[\u0900-\u097f]")
GARBLED = re.compile(r"[\u0100-\u024f\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]|(?:/g?\d+){3,}")

# Glued words: a token that is not an English word but splits into English
# words, at least one a short function word ("ofthe", "islaidon",
# "theMinister", "detailsof"). Word list: wordfreq's English frequencies
# (zipf scale, pinned in pyproject.toml); a word "is" English at zipf >= 3.0
# (about once per million words). See docs/TEXT_FIDELITY.md for how this was
# tuned and what it misses.
FUNCTION_WORDS = frozenset(
    "a an the of in on to is are was were be been by for and or as at it its this "
    "that with from not no has have had will may any all per so if".split()
)
# Tokens the rule above flags that are printed as one word (names, acronyms,
# a printed misspelling), each checked against a page image of one occurrence
# (docs/TEXT_FIDELITY.md). Exact case, so "onland" style common-word glue is
# still caught.
NOT_GLUED = frozenset(
    "TOKHAN AWAS NoBroker inStem NOOR BEAS LeadIT CITIIS ALEAP FoundIt FOUNDIT "
    "mechanisations IntelliSmart InnoFest ChipIN PRAYAS NELLOR ACARE AHELP ASIS "
    "ATAS ITSSO SAMAON ASION inititatives antidysentrica".split()
)


def _zipf(word: str) -> float:
    return zipf_frequency(word, "en")


@cache
def _split_words(token: str, first: bool = True) -> tuple[str, ...] | None:
    """token as a run of two or more English words (longest first part
    first), or None."""
    if not token:
        return ()
    for i in range(len(token) - first, 0, -1):
        part, last = token[:i], i == len(token)
        if part in FUNCTION_WORDS:
            ok = (part != "a" or first) and (part not in ("a", "an") or not last)
        else:
            ok = len(part) >= 4 and _zipf(part) >= 3.0
        if ok and (rest := _split_words(token[i:], False)) is not None:
            return (part, *rest)
    return None


@cache
def _glued(token: str) -> bool:
    if token[:1].isupper() and token[1:].islower():  # Titlecase: names
        return False
    if re.fullmatch(r"[A-Z]{2,}s", token):  # acronym plurals: ASHAs, ITIs
        return False
    t = token.lower()
    if len(t) < 4 or token in NOT_GLUED:
        return False
    parts = _split_words(t)
    if not parts or len(parts) < 2 or not FUNCTION_WORDS.intersection(parts):
        return False
    # A real word that splits ("into", "within", "thereof") is common;
    # pure function-word glue ("ofthe" 3.3) is commoner on the web than mixed.
    known = 3.5 if FUNCTION_WORDS.issuperset(parts) else 1.0
    return _zipf(t) < known


# Two or more two-decimal numbers run together, as when table cells merge:
# "1.321.930.00" for the printed cells "1.32", "1.93", "0.00".
_GLUED_NUMBERS = re.compile(r"(?<![\d.])(?:\d+\.\d{2}){2,}(?![\d.])")


def glued_words(text: str) -> list[str]:
    """Tokens of text that look like words (or table numbers) run together,
    words first, each in order."""
    return [w for w in re.findall(r"[A-Za-z]+", text) if _glued(w)] + _GLUED_NUMBERS.findall(text)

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


def respace(layout: str, plain: str) -> str:
    """Layout text with the word spaces of plain-mode text.

    pypdf's layout mode places text on a character grid and so drops some word
    spaces ("islaidon") and adds others inside words ("e         -JP", "eac h",
    "1 st" for a superscript). Plain mode spaces words by the PDF's own gaps.
    Each layout line's characters (whitespace ignored) are looked up in the
    page's plain text (whitespace ignored). Where the line is found, and every
    place it is found agrees on the spacing, the line takes plain mode's word
    breaks: a space is inserted inside a word where plain mode has whitespace,
    and a layout gap is removed where plain mode has none, except a gap of two
    or more spaces between two digits (table columns of numbers stay apart).
    Plain mode also puts a space where the font changes ("Annexure ." after a
    bold word) and before a superscript ordinal ("7 th"), so no space is
    inserted before closing punctuation, after opening punctuation, or between
    a digit and st/nd/rd/th.
    A line not found that way is matched word by word, and only gets spaces
    inserted. No character other than a space is added, changed, moved or
    removed.
    """
    chars, breaks = [], set()
    for ch in plain:
        if ch.isspace():
            breaks.add(len(chars))
        else:
            chars.append(ch)
    flat = "".join(chars)

    def cuts(key: str) -> set[tuple[int, ...]]:
        return {
            tuple(k - at for k in range(at + 1, at + len(key)) if k in breaks)
            for at in (m.start() for m in re.finditer(re.escape(key), flat))
        }

    def spaced(word: str, cut: set[int], at: int) -> str:
        return "".join(
            (" " if j and at + j in cut and _may_split(word[:j], word[j:]) else "") + c
            for j, c in enumerate(word)
        )

    out = []
    for line in layout.split("\n"):
        words = list(re.finditer(r"\S+", line))
        found = cuts("".join(w[0] for w in words)) if words else set()
        parts, pos, at = [], 0, 0
        if len(found) == 1:
            cut = set(found.pop())
            for w in words:
                gap = line[pos : w.start()]
                joined = at and at not in cut and not (len(gap) > 1 and parts[-1][-1:].isdigit() and w[0][0].isdigit())
                parts.append("" if joined else gap)
                parts.append(spaced(w[0], cut, at))
                at, pos = at + len(w[0]), w.end()
        else:
            for w in words:
                parts.append(line[pos : w.start()])
                one = cuts(w[0])
                parts.append(spaced(w[0], set(one.pop()), 0) if len(one) == 1 else w[0])
                pos = w.end()
        parts.append(line[pos:])
        out.append("".join(parts))
    return "\n".join(out)


def _may_split(left: str, right: str) -> bool:
    """Whether plain mode's space between left and right can be a word space."""
    if right[0] in ".,;:!?)]}\u201d\u2019\u037e" or left[-1] in "([{\u201c\u2018":  # \u037e: Greek ";"
        return False
    return not (left[-1].isdigit() and re.match(r"(st|nd|rd|th)\b", right))


def _layout_text(page, plain: str) -> tuple[str, bool]:
    """Layout-mode text with plain mode's word spaces (respace), or plain text
    (False) when layout mode fails or warns that it dropped rotated text."""
    seen = _Warnings()
    logging.getLogger("pypdf").addHandler(seen)
    try:
        text = page.extract_text(extraction_mode="layout")
    except RecursionError:  # pypdf's layout mode on deeply nested pages
        return plain, False
    finally:
        logging.getLogger("pypdf").removeHandler(seen)
    if any("Rotated text" in m for m in seen.messages):
        return plain, False
    return respace(text, plain), True


def printed_pages(reader: PdfReader, wanted: set[int]) -> dict[int, tuple[int, str, bool]]:
    """{printed page number: (PDF page index, text without its page-number line,
    whether layout mode worked)} for the wanted pages.

    Every page whose foot carries a number must sit at index = number + one
    constant offset; anything else raises. Pages without a readable number
    (section title pages, some scanned or table pages) take their place in that
    sequence and keep all their text.
    """
    texts, offsets = [], set()  # (printed number or None, page, plain text)
    for i, page in enumerate(reader.pages):
        plain = page.extract_text()
        n, _ = page_number(plain)  # the foot is reliable in plain mode
        texts.append((n, page, plain))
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
        text, layout_ok = _layout_text(texts[i][1], texts[i][2])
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


# Printed ministry names the Debates index spells differently: letter key
# (see _key) of the printed name -> the index's own spelling.
PRINTED_AS = {
    "AYUSH": "AYURVEDA, YOGA AND NATUROPATHY, UNANI, SIDDHA AND HOMOEOPATHY",
    "FISHERIESANIMALHUSBANDRYANDDAIRYING": "FISHRIES, ANIMAL HUSBANDRY AND DAIRYING",
}


def _key(name: str) -> str:
    return re.sub(r"[^A-Z]", "", name.upper().replace("&", "AND"))


def _named(text: str, names: dict[str, str]) -> str | None:
    """The ministry text starts with, in the index's spelling, or None. A name
    may be followed by more words ("… be pleased", "… DEPARTMENT OF …"), so
    the longest name that prefixes the text wins."""
    k = _key(text)
    hits = [n for nk, n in names.items() if k.startswith(nk)]
    return max(hits, key=len) if hits else None


def printed_ministry(question: str, number: str, known: list[str]) -> tuple[str | None, str | None]:
    """(ministry in the answer sheet's "MINISTRY OF …" header, ministry in its
    "Will the Minister of … be pleased" line), each in the index's spelling
    (one of known), or None where the line is absent or names no known
    ministry. Both must belong to this question: the header is the last one
    before its "<number>. SHRI …" line and the "Will" line the first after it,
    so text that holds another question's sheet gives (None, None). A header
    may wrap onto the next line."""
    names = {_key(n): n for n in known} | {k: v for k, v in PRINTED_AS.items() if v in known}
    lines = question.splitlines()
    head = re.compile(rf"\s*\*?\s*{number}(?!\d)[\s.#):*]*([A-Za-z].*)?")
    at = next((i for i, line in enumerate(lines) if head.fullmatch(line)), None)
    if at is None:
        return None, None
    header = None
    for i in range(at - 1, -1, -1):
        if m := re.fullmatch(r"\s*MINISTRY\s+OF\s+(.+)", lines[i]):
            header = _named(m[1], names) if _key(m[1]) in names else _named(f"{m[1]} {lines[i + 1]}", names)
            break
    m = re.match(r".{0,400}?Will the Minister of (.{3,120}?)\s*be pleased", " ".join("\n".join(lines[at:]).split()), re.I)
    return header, (_named(m[1], names) if m else None)


def ministry_from_sheet(index_ministry: str, question: str, number: str, known: list[str]) -> str:
    """The printed ministry where the header and the "Will the Minister" line
    name the same one; otherwise the index's."""
    header, will = printed_ministry(question, number, known)
    return header if header and header == will else index_ministry


# Issue #20: the text must be this record's own answer sheet. On 2025-04-01 the
# index's page ranges are 21 pages behind the Part-I PDF, so most records held
# another question's sheet. A sheet prints "QUESTION NO. N" (spaces inside N
# happen: "NO. 1      820") and a "N. SHRI …:" line; an oral answer prints
# "*N. SHRI …". Spelled "QUESTION NO-1261", "#1671.", "1550. # SMT." too.
_QNO = re.compile(r"QUESTION *NO\b[ .:\-–]*[#*]? *(\d(?: *\d){0,4})(?!\d)", re.I)
_HONORIFIC = r"(?:SHRI|SHRIMATI|SMT|DR|MS|MR|MRS|KUMARI|SUSHRI|PROF|SANT)\b"
_QLINE = re.compile(r"[#*]? *(\d{1,4}) *[#*]? *[.:)]? *[#*]? *(?=([A-Za-z]))")


def question_numbers(text: str) -> list[str]:
    """Question numbers the text prints as headers, in order: "QUESTION NO. N"
    and lines starting "N. SHRI …" (any honorific)."""
    found = []
    for line in text.splitlines():
        s = line.strip()
        found += [n.replace(" ", "") for n in _QNO.findall(s)]
        if (m := _QLINE.match(s)) and re.match(_HONORIFIC, s[m.end() :], re.I):
            found.append(m[1])
    return found


def has_own_number(text: str, number: str) -> bool:
    """Whether the text prints "QUESTION NO. <number>" or a line starting
    "<number>." followed by a name (as printed_members reads it)."""
    for line in text.splitlines():
        s = line.strip()
        if number in (n.replace(" ", "") for n in _QNO.findall(s)):
            return True
        if (m := _QLINE.match(s)) and m[1] == number:
            return True
    return False


def misaligned(text: str, number: str, answer_type: str, reasons: list[str]) -> bool:
    """Whether the text is (also) another question's: readable text without
    this question's number, or a written answer whose first printed question
    number is another one. Hindi or glyph-coded text often has no readable
    number, so it is only judged by the second test. An oral answer's pages
    end with the next question's start, and Hindi ones print their own number
    in Devanagari, so it is only judged by the first."""
    if not text.strip():
        return False
    if not {"hindi", "garbled"} & set(reasons) and not has_own_number(text, number):
        return True
    first = next(iter(question_numbers(text)), None)
    return answer_type == "written" and first is not None and first != number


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
        "hindi": HINDI.search(plain := page.extract_text()) is not None,
        "garbled": GARBLED.search(plain) is not None,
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


def build_record(
    ix: dict, text: str, day: dict, flags: list[dict], known: list[str],
    pages_index: list[int] | None = None, off_index: bool = False,
) -> dict:
    """One output record from an index entry and the cleaned text of its pages.
    known: every ministry name the index uses this session. pages_index: the
    index's own range, when the text was taken from other (verified) pages;
    off_index: the index's range is proven wrong and no other was verified,
    so the text is flagged as misaligned (issue #20)."""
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
        "ministry": ministry_from_sheet(ix["ministry"][0], question, number, known),
        "ministry_index": ix["ministry"][0],
        "subject": ix["title"],
        "members": (members := printed_members(question, number) or ix["questionerName"]),
        "member_ids": member_ids(members, load_aliases()),
        "answered_by": answered_by(answer),
        "question_text": question,
        "answer_text": answer,
        "source": {
            "pdf_url": day["pdf_url"],
            "pdf_sha256": day["pdf_sha256"],
            "vol_or_session": day["vol"],
            "no": day["no"],
            "pages": [first, last],
            **({"pages_index": pages_index} if pages_index else {}),
            "report_date": day["date"],
            "item_pdf_url": ix["files"][0],
        },
        "credit": credit(day["vol"], day["no"], day["date"], first, last),
    }
    if not printed_members(question, number):
        rec["members_from_index"] = True  # no "<number>. SHRI …:" line in the text
    if [] in rec["member_ids"]:
        rec["members_unmatched"] = True  # a spelling not in member-aliases.json (or not a name)
    if not parts:
        rec["split_failed"] = True  # no "ANSWER" line: whole text is in answer_text
    if any(f["table"] for f in flags):
        rec["has_unextracted_table"] = True
    if any(f["no_text"] for f in flags):
        rec["has_unextracted_page"] = True
    if any(f["ocr"] for f in flags):
        rec["has_ocr_text"] = True  # a scan; its OCR layer is not the printed text
    reasons = [
        reason
        for reason, hit in (
            ("hindi", HINDI.search(text) or any(f.get("hindi") for f in flags)),
            ("garbled", GARBLED.search(text) or any(f.get("garbled") for f in flags)),
            ("ocr", rec.get("has_ocr_text")),
            ("layout_failed", any(f.get("plain") for f in flags)),  # reading order not checked
            ("glued_words", glued_words(text)),
        )
        if hit
    ]
    if off_index or misaligned(text, number, rec["answer_type"], reasons):
        rec["answered_by"] = None  # it would be read from another question's sheet
        rec["has_misaligned_text"] = True
        reasons.append("misaligned")
    if reasons:
        rec["has_unreliable_text"] = True
        rec["unreliable_reasons"] = reasons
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


_SHEET = re.compile(r"\b(UN)?STARRED *QUESTION *NO\b[ .:\-\u2013]*[#*]? *(\d(?: *\d){0,4})(?!\d)", re.I)


def sheet_pages(reader: PdfReader) -> tuple[dict[tuple[str, str], int], int]:
    """({(kind, number): first printed page whose plain text prints "STARRED
    QUESTION NO. <number>" (or UNSTARRED)}, the last printed page number),
    over the whole PDF."""
    found: dict[tuple[str, str], int] = {}
    last = 0
    for page in reader.pages:
        n, body = page_number(page.extract_text())
        if n is None:
            continue
        last = max(last, n)
        for un, num in _SHEET.findall(body):
            found.setdefault(("unstarred" if un else "starred", num.replace(" ", "")), n)
    return found, last


def _pages(ix: dict) -> tuple[int, int]:
    a, b = map(int, ix["pageNoFromTo"].split("-"))
    return a, b


def index_shift(ixs: list[dict], sheets: dict[tuple[str, str], int]) -> int:
    """How many printed pages the index's ranges for one report are behind
    its PDF (issue #20): the difference, shared by more than half of the
    written answers found, between the page printing a sheet's "QUESTION NO."
    and the index's first page for it; 0 otherwise."""
    deltas = Counter(
        sheets[k] - _pages(r)[0]
        for r in ixs
        if ANSWER_TYPE[r["debateTitleSubject"]] == "written"
        and (k := (r["questionType"].lower(), r["questionNo"])) in sheets
    )
    shift, n = deltas.most_common(1)[0] if deltas else (0, 0)
    return shift if n * 2 > sum(deltas.values()) else 0


def own_sheet(rec: dict, next_page: str | None, day_numbers: set[str]) -> bool:
    """Whether a record's text is its own answer sheet, whole: it prints the
    record's number and subject, no other question number of that day, and
    the page after it (None: none) starts something else: another question's
    sheet or a section title."""
    text = rec["question_text"] + "\n" + rec["answer_text"]
    nxt = next_page.strip() if next_page is not None else ""
    return (
        not rec.get("has_misaligned_text")
        and has_own_number(text, rec["number"])
        and _key(rec["subject"]) in _key(text)
        and not (set(question_numbers(text)) & day_numbers) - {rec["number"]}
        and (
            next_page is None
            or bool(set(question_numbers(nxt)) - {rec["number"]})
            or re.match(r"(WRITTEN|ORAL) ANSWERS", nxt) is not None
        )
    )


def day_records(reader: PdfReader, ixs: list[dict], day: dict, known: list[str]) -> tuple[list[dict], int]:
    """The records of one report, and the index's page shift for it. Where the
    index's ranges are off (index_shift), each record takes its range moved by
    the shift if that is its own sheet (own_sheet), keeping the index's range
    as source.pages_index; otherwise its index range, flagged misaligned."""
    sheets, last = sheet_pages(reader)
    shift = index_shift(ixs, sheets)
    wanted = {p for r in ixs for p in range(_pages(r)[0], _pages(r)[1] + 1)}
    if shift:
        wanted |= {p + shift for p in wanted} | {p + shift + 1 for p in wanted}
        wanted &= set(range(1, last + 1))
    pages = printed_pages(reader, wanted)
    day_numbers = {r["questionNo"] for r in ixs}

    def build(r: dict, a: int, b: int, **kw) -> dict:
        text = clean("\n".join(pages[p][1] for p in range(a, b + 1)))
        flags = [
            page_flags(reader.pages[pages[p][0]], pages[p][1]) | {"plain": not pages[p][2]}
            for p in range(a, b + 1)
        ]
        return build_record({**r, "pageNoFromTo": f"{a}-{b}"}, text, day, flags, known, **kw)

    records = []
    for r in sorted(ixs, key=_pages):
        a, b = _pages(r)
        if not shift:
            records.append(build(r, a, b))
            continue
        moved = build(r, a + shift, b + shift, pages_index=[a, b])
        nxt = pages[b + shift + 1][1] if b + shift + 1 in pages else None
        records.append(moved if own_sheet(moved, nxt, day_numbers) else build(r, a, b, off_index=True))
    return records, shift


def ingest(session: int, cache: Path, fetched_on: str) -> dict:
    index, rows_count = fetch_index(session, cache)
    if unknown := {r["debateTitleSubject"] for r in index} - ANSWER_TYPE.keys():
        raise ValueError(f"index has unknown sections: {unknown}")
    by_report: dict[str, list[dict]] = {}
    for r in index:
        by_report.setdefault(BOUND_IN.get(r["date"], r["date"]), []).append(r)
    records, covers = [], {}
    known = sorted({r["ministry"][0] for r in index})
    for date in sorted(by_report):
        url = part_one_url(session, date, cache)
        pdf = fetch(url, cache / "pdf" / str(session) / f"{date}.pdf")
        reader = PdfReader(pdf)
        vol, no = parse_cover(reader.pages[0].extract_text(), session, date)
        day = {"pdf_url": url, "pdf_sha256": sha256(pdf), "vol": vol, "no": no, "date": date}
        covers.setdefault(no, []).append(date)
        recs, shift = day_records(reader, by_report[date], day, known)
        records += recs
        print(f"{date}: Vol.{vol} No.{no}, {len(recs)} records, index pages shifted by {shift}", flush=True)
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

