"""python -m civic_ingest rajya-sabha [--session N] [--cache DIR] [--out DIR]
python -m civic_ingest member-ids [--out DIR]
python -m civic_ingest ministry [--out DIR]

Run from the repo root. Downloads go to --cache (gitignored); output to --out.
member-ids re-applies data/parliament/member-aliases.json to the records in
--out without downloading anything; every other field is kept as it is.
ministry does the same for `ministry`: the index's value is kept as
`ministry_index`, and `ministry` is the printed one where the answer sheet's
header and its "Will the Minister of …" line agree (see ministry_from_sheet).
"""

import argparse
import datetime
import hashlib
import json
from pathlib import Path

from .members import load_aliases, member_ids
from .rajya_sabha import ingest, ministry_from_sheet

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
                (keys.index(k) for k in ("has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_unreliable_text") if k in out),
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


def main() -> None:
    ap = argparse.ArgumentParser(prog="civic_ingest")
    ap.add_argument("dataset", choices=["rajya-sabha", "member-ids", "ministry"])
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
    data = ingest(a.session, Path(a.cache), datetime.date.today().isoformat())
    write(data, Path(a.out))
    m = data["meta"]
    flags = {k: sum(k in r for r in data["records"]) for k in ("split_failed", "has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_unreliable_text", "members_from_index")}
    print(f"{a.out}: {m['record_count']} records (index rowsCount: {m['index_rows_count']}); {flags}")


if __name__ == "__main__":
    main()
