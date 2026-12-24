"""Member names: the reviewed alias table (data/parliament/member-aliases.json)
maps each spelling found in `members` to Rajya Sabha member numbers (mpsno)
from the official member list. `members` itself stays as printed."""

import json
import re
from functools import cache
from pathlib import Path

ALIASES = Path(__file__).resolve().parents[3] / "data" / "parliament" / "member-aliases.json"

_HONORIFIC = re.compile(r"^(SHRI|SH|SMT|DR|MS|MRS|MR|KUMARI|SUSHRI|PROF)\b\.?\s*")


def name_key(name: str) -> str:
    """Letters only, upper case, leading honorifics dropped: "Shri. R. Dharmar"
    and "SHRI R.DHARMAR" -> "RDHARMAR". "Ʃ" is pypdf's reading of the "tt"
    ligature ("BriƩas")."""
    s = name.upper().replace("Ʃ", "TT")
    s = re.sub(r"[.:,\s]+", " ", s).strip()
    prev = None
    while prev != s:
        prev, s = s, _HONORIFIC.sub("", s).strip()
    return re.sub(r"[^A-Z]", "", s)


def official_display(name: str) -> str:
    """The member list's "Last, Honorific First" -> "Honorific First Last"."""
    last, _, first = name.strip().partition(",")
    return " ".join(f"{first} {last}".split())


@cache
def load_aliases(path: Path = ALIASES) -> dict[str, list[int]]:
    return {k: v["mpsno"] for k, v in json.loads(path.read_text(encoding="utf-8"))["aliases"].items()}


def member_ids(members: list[str], aliases: dict[str, list[int]]) -> list[list[int]]:
    """One list per `members` entry, in the same order: the member numbers its
    spelling maps to (two or more where one line prints several names), or []
    where the spelling is not in the table."""
    return [aliases.get(m, []) for m in members]
