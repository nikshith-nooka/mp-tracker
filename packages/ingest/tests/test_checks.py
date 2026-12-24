import pytest
from pypdf import PdfWriter

from civic_ingest.checks import assert_row_count
from civic_ingest.source import pdf_meta


def test_row_count_names_missing_and_duplicate_serials():
    with pytest.raises(ValueError, match=r"missing s_no: \[2\]; duplicate s_no: \[1\]"):
        assert_row_count([{"s_no": 1}, {"s_no": 1}], 2)
    assert_row_count([{"s_no": 2}, {"s_no": 1}], 2)


def test_pdf_meta_hashes_and_counts_pages(tmp_path):
    pdf = tmp_path / "a.pdf"
    w = PdfWriter()
    w.add_blank_page(10, 10)
    w.write(pdf)
    meta = pdf_meta(str(pdf), "https://example.invalid/a.pdf", "2026-12-24")
    assert meta["pages"] == 1 and len(meta["sha256"]) == 64
    with pytest.raises(ValueError):
        pdf_meta(str(pdf), "u", "24-12-2026")
