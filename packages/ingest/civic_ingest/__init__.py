"""Government PDFs to versioned JSON with row-count checks."""


def check_row_count(rows: list[object], expected: int) -> None:
    """Raise if the parsed table does not have the expected number of rows."""
    if len(rows) != expected:
        raise ValueError(f"expected {expected} rows, got {len(rows)}")
