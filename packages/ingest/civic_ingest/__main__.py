"""python -m civic_ingest rajya-sabha [--session N] [--cache DIR] [--out DIR]
python -m civic_ingest member-ids [--out DIR]
python -m civic_ingest ministry [--out DIR]
python -m civic_ingest realign [--cache DIR] [--out DIR]

Run from the repo root. Downloads go to --cache (gitignored); output to --out.
member-ids re-applies data/parliament/member-aliases.json to the records in
--out without downloading anything; every other field is kept as it is.
ministry does the same for `ministry`: the index's value is kept as
`ministry_index`, and `ministry` is the printed one where the answer sheet's
header and its "Will the Minister of …" line agree (see ministry_from_sheet).
realign (issue #20) reads the cached index and Part-I PDFs (it downloads only
what is missing) and finds, per report, how far the index's page ranges are
behind the PDF (index_shift). Records of a report with a shift are rebuilt as
the ingest builds them (day_records); every other record is kept as it is,
flagged has_misaligned_text if its text is another question's (misaligned).
"""

import argparse
import datetime
import hashlib
import json
from pathlib import Path

from .members import load_aliases, member_ids
from pypdf import PdfReader

from .rajya_sabha import (
    ANSWER_TYPE,
    BOUND_IN,
    day_records,
    fetch,
    fetch_index,
    index_shift,
    ingest,
    misaligned,
    ministry_from_sheet,
    part_one_url,
    sheet_pages,
)

MAX_BYTES = 20_000_000  # above this, one file per sitting date


def dumps(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def write(data: dict, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    whole = dumps(data)
    if len(whole.encode()) <= MAX_BYTES:
        (out / "questions.json").write_text(whole, encoding="utf-8")
        return
    shards = []
    (out / "questions").mkdir(exist_ok=True)
    for date in sorted({r["date"] for r in data["records"]}):
        recs = [r for r in data["records"] if r["date"] == date]
        body = dumps({"meta": {"session": data["meta"]["session"], "date": date, "record_count": len(recs)}, "records": recs})
        (out / "questions" / f"{date}.json").write_text(body, encoding="utf-8")
        shards.append({
            "date": date,
            "path": f"questions/{date}.json",
            "record_count": len(recs),
            "sha256": hashlib.sha256(body.encode()).hexdigest(),
        })
    (out / "questions.json").write_text(dumps({"meta": data["meta"], "shards": shards}), encoding="utf-8")


def read(out: Path) -> dict:
    index = json.loads((out / "questions.json").read_text(encoding="utf-8"))
    if "records" in index:
        return index
    recs = [r for s in index["shards"] for r in json.loads((out / s["path"]).read_text(encoding="utf-8"))["records"]]
    return {"meta": index["meta"], "records": recs}


def apply_member_ids(data: dict) -> dict:
    """member_ids (and members_unmatched) set from the alias table, placed
    after `members`; nothing else changes."""
    aliases = load_aliases()
    records = []
    for r in data["records"]:
        r = {k: v for k, v in r.items() if k not in ("member_ids", "members_unmatched")}
        ids = member_ids(r["members"], aliases)
        out = {}
        for k, v in r.items():
            out[k] = v
            if k == "members":
                out["member_ids"] = ids
        if [] in ids:
            keys = list(out)
            at = keys.index("split_failed") if "split_failed" in out else next(
                (keys.index(k) for k in ("has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_misaligned_text", "has_unreliable_text") if k in out),
                len(keys),
            )
            out = dict([*list(out.items())[:at], ("members_unmatched", True), *list(out.items())[at:]])
        records.append(out)
    return {"meta": data["meta"], "records": records}


def apply_ministry(data: dict) -> dict:
    """ministry_index (the index's value) placed after `ministry`, and
    `ministry` from the answer sheet where it agrees with itself; nothing else
    changes."""
    known = sorted({r.get("ministry_index", r["ministry"]) for r in data["records"]})
    records = []
    for r in data["records"]:
        index = r.get("ministry_index", r["ministry"])
        out = {}
        for k, v in r.items():
            if k == "ministry_index":
                continue
            out[k] = v
            if k == "ministry":
                out["ministry"] = ministry_from_sheet(index, r["question_text"], r["number"], known)
                out["ministry_index"] = index
        records.append(out)
    return {"meta": data["meta"], "records": records}


def flag_misaligned(r: dict) -> dict:
    """r with has_misaligned_text and the "misaligned" reason, placed as
    build_record places them, and no answered_by (read from another sheet)."""
    reasons = [*r.get("unreliable_reasons", []), "misaligned"]
    out = {k: v for k, v in r.items() if k not in ("has_unreliable_text", "unreliable_reasons")}
    out["answered_by"] = None
    return out | {"has_misaligned_text": True, "has_unreliable_text": True, "unreliable_reasons": reasons}


def realign(data: dict, session: int, cache: Path) -> dict:
    index, _ = fetch_index(session, cache)
    by_report: dict[str, list[dict]] = {}
    for r in index:
        by_report.setdefault(BOUND_IN.get(r["date"], r["date"]), []).append(r)
    known = sorted({r["ministry"][0] for r in index})
    by_id = {r["id"]: r for r in data["records"]}
    rebuilt = {}
    for date in sorted(by_report):
        pdf = fetch(part_one_url(session, date, cache), cache / "pdf" / str(session) / f"{date}.pdf")
        reader = PdfReader(pdf)
        sheets, _ = sheet_pages(reader)
        shift = index_shift(by_report[date], sheets)
        written = [r for r in by_report[date] if ANSWER_TYPE[r["debateTitleSubject"]] == "written"]
        found = sum((r["questionType"].lower(), r["questionNo"]) in sheets for r in written)
        print(f"{date}: index pages shifted by {shift} ({found} of {len(written)} written sheets found)", flush=True)
        if not shift:
            continue
        old = next(r for r in data["records"] if r["source"]["report_date"] == date)["source"]
        day = {"pdf_url": old["pdf_url"], "pdf_sha256": old["pdf_sha256"], "vol": old["vol_or_session"], "no": old["no"], "date": date}
        recs, _ = day_records(reader, by_report[date], day, known)
        rebuilt |= {r["id"]: r for r in recs}
    records = []
    for r in data["records"]:
        if r["id"] in rebuilt:
            r = rebuilt[r["id"]]
        elif not r.get("has_misaligned_text") and misaligned(
            r["question_text"] + "\n" + r["answer_text"], r["number"], r["answer_type"], r.get("unreliable_reasons", [])
        ):
            r = flag_misaligned(r)
        records.append(r)
    assert [r["id"] for r in records] == list(by_id)
    return {"meta": data["meta"], "records": records}


def main() -> None:
    ap = argparse.ArgumentParser(prog="civic_ingest")
    ap.add_argument("dataset", choices=["rajya-sabha", "member-ids", "ministry", "realign"])
    ap.add_argument("--session", type=int, default=267)
    ap.add_argument("--cache", default=".cache/rs")
    ap.add_argument("--out", default="data/parliament")
    a = ap.parse_args()
    if a.dataset == "member-ids":
        data = apply_member_ids(read(Path(a.out)))
        write(data, Path(a.out))
        n = sum("members_unmatched" in r for r in data["records"])
        print(f"{a.out}: member_ids on {len(data['records'])} records; {n} with an unmatched spelling")
        return
    if a.dataset == "ministry":
        data = apply_ministry(read(Path(a.out)))
        write(data, Path(a.out))
        n = sum(r["ministry"] != r["ministry_index"] for r in data["records"])
        print(f"{a.out}: ministry on {len(data['records'])} records; {n} differ from the index")
        return
    if a.dataset == "realign":
        data = realign(read(Path(a.out)), a.session, Path(a.cache))
        write(data, Path(a.out))
        moved = sum("pages_index" in r["source"] for r in data["records"])
        n = sum("has_misaligned_text" in r for r in data["records"])
        print(f"{a.out}: {moved} records re-sliced from the PDF; {n} flagged has_misaligned_text")
        return
    data = ingest(a.session, Path(a.cache), datetime.date.today().isoformat())
    write(data, Path(a.out))
    m = data["meta"]
    flags = {k: sum(k in r for r in data["records"]) for k in ("split_failed", "has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_misaligned_text", "has_unreliable_text", "members_from_index")}
    print(f"{a.out}: {m['record_count']} records (index rowsCount: {m['index_rows_count']}); {flags}")


if __name__ == "__main__":
    main()
