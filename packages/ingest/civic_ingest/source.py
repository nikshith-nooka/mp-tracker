"""Provenance for an ingested PDF."""

import datetime
import hashlib

from pypdf import PdfReader


def pdf_meta(pdf_path: str, source_url: str, fetched_on: str) -> dict:
    """Return {source_url, fetched_on, sha256, pages} for a local copy of a source PDF."""
    datetime.date.fromisoformat(fetched_on)  # raises unless YYYY-MM-DD
    with open(pdf_path, "rb") as f:
        sha256 = hashlib.sha256(f.read()).hexdigest()
    return {
        "source_url": source_url,
        "fetched_on": fetched_on,
        "sha256": sha256,
        "pages": len(PdfReader(pdf_path).pages),
    }
