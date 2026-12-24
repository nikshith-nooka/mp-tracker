"""Row-count checks that name what is wrong."""

from collections import Counter


def assert_row_count(rows: list[dict], expected: int, key: str = "s_no") -> None:
    """Raise unless rows[key] holds each serial number 1..expected exactly once."""
    seen = Counter(int(r[key]) for r in rows)
    want = set(range(1, expected + 1))
    problems = []
    if missing := sorted(want - seen.keys()):
        problems.append(f"missing {key}: {missing}")
    if dupes := sorted(k for k, n in seen.items() if n > 1):
        problems.append(f"duplicate {key}: {dupes}")
    if extra := sorted(seen.keys() - want):
        problems.append(f"extra {key}: {extra}")
    if problems:
        raise ValueError(f"expected {expected} rows, got {len(rows)}; " + "; ".join(problems))
