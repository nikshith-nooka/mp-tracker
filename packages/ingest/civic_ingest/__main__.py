"""python -m civic_ingest rajya-sabha [--session N] [--cache DIR] [--out DIR]

Run from the repo root. Downloads go to --cache (gitignored); output to --out.
"""

import argparse
import datetime
import hashlib
import json
from pathlib import Path

from .rajya_sabha import ingest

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


def main() -> None:
    ap = argparse.ArgumentParser(prog="civic_ingest")
    ap.add_argument("dataset", choices=["rajya-sabha"])
    ap.add_argument("--session", type=int, default=267)
    ap.add_argument("--cache", default=".cache/rs")
    ap.add_argument("--out", default="data/parliament")
    a = ap.parse_args()
    data = ingest(a.session, Path(a.cache), datetime.date.today().isoformat())
    write(data, Path(a.out))
    m = data["meta"]
    flags = {k: sum(k in r for r in data["records"]) for k in ("split_failed", "has_unextracted_table", "has_unextracted_page", "has_ocr_text", "has_unreliable_text", "members_from_index")}
    print(f"{a.out}: {m['record_count']} records (index rowsCount: {m['index_rows_count']}); {flags}")


if __name__ == "__main__":
    main()
