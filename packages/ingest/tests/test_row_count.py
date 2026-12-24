import pytest

from civic_ingest import check_row_count


def test_matching_count_passes():
    check_row_count([1, 2, 3], 3)


def test_mismatched_count_raises():
    with pytest.raises(ValueError, match="expected 2 rows, got 3"):
        check_row_count([1, 2, 3], 2)
