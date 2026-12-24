"""Issue #12: the reviewed alias table against the official member list snapshot."""

import datetime
import json
import re
from pathlib import Path

from civic_ingest.members import load_aliases, member_ids, name_key, official_display

DATA = Path(__file__).resolve().parents[3] / "data" / "parliament"
TABLE = json.loads((DATA / "member-aliases.json").read_text(encoding="utf-8"))
OFFICIAL = {m["mpsno"]: m for m in json.loads((DATA / "members-official.json").read_text(encoding="utf-8"))["members"]}
KEYS = {name_key(official_display(m["name"])): i for i, m in OFFICIAL.items()}


def _records():
    meta = json.loads((DATA / "questions.json").read_text(encoding="utf-8"))
    for s in meta["shards"]:
        yield from json.loads((DATA / s["path"]).read_text(encoding="utf-8"))["records"]


def _exact(spelling):
    k = name_key(spelling)
    for h in ("", "SHRI", "SMT", "DR"):  # an honorific glued on: "SHRIVAIKO"
        if k.startswith(h) and k[len(h) :] in KEYS:
            return KEYS[k[len(h) :]]
    return None


def test_name_key():
    assert name_key("SHRI R. DHARMAR") == name_key("Shri. R. Dharmar") == name_key("R.DHARMAR") == "RDHARMAR"
    assert name_key("BABURAM\xa0NISHAD") == name_key("Smt. Dr. Baburam Nishad") == "BABURAMNISHAD"
    assert official_display("Dharmar, Shri R. ") == "Shri R. Dharmar"


def test_every_alias_maps_to_a_member_in_the_official_snapshot():
    for spelling, a in TABLE["aliases"].items():
        assert a["mpsno"], spelling
        for i, name in zip(a["mpsno"], a["names"], strict=True):
            assert OFFICIAL[i]["name"] == name, spelling


def test_aliased_members_sat_in_session_267():
    """Last term overlaps 31 Jan-4 Apr 2025, or (re-elected since) more than one term."""
    day = lambda s: datetime.datetime.strptime(s, "%d/%m/%Y").date()  # noqa: E731
    for i in {i for a in TABLE["aliases"].values() for i in a["mpsno"]}:
        m = OFFICIAL[i]
        overlaps = day(m["notificationDate"]) <= datetime.date(2025, 4, 4) <= day(m["expirationDate"]) or (
            day(m["notificationDate"]) <= datetime.date(2025, 1, 31) <= day(m["expirationDate"])
        )
        assert overlaps or m["termCount"] > 1, m


def test_exact_and_split_entries_follow_from_the_names():
    for spelling, a in TABLE["aliases"].items():
        if a["how"] == "exact":
            assert [_exact(spelling)] == a["mpsno"], spelling
        elif a["how"] == "split":
            parts = [p for p in re.split(r"\s*(?:,|:|\bAND$)\s*|\s+(?=(?:SHRI|SMT|DR)\b\.?)", spelling) if p.strip()]
            if len(parts) > 1 and all(map(_exact, parts)):
                assert [_exact(p) for p in parts] == a["mpsno"], spelling
            else:
                assert a["why"], spelling
        else:
            assert a["how"] in {"typo", "variant", "wrapped"} and a["why"], spelling


def test_every_spelling_is_matched_or_listed_once():
    spellings = {m for r in _records() for m in r["members"]}
    # Not ==: since #20 re-sliced 2025-04-01, 54 index spellings used only by
    # its records are unused; they stay until their removal is approved.
    assert spellings <= TABLE["aliases"].keys() | TABLE["unmatched"].keys()
    assert not TABLE["aliases"].keys() & TABLE["unmatched"].keys()


def test_committed_member_ids_come_from_the_table():
    aliases = load_aliases()
    for r in _records():
        assert r["member_ids"] == member_ids(r["members"], aliases), r["id"]
        assert r.get("members_unmatched", False) == ([] in r["member_ids"]), r["id"]
