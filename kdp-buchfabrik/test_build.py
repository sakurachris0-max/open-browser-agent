from pathlib import Path
import json, zipfile
import fitz
from PIL import Image
from docx import Document

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output"
data = json.loads((ROOT / "book.json").read_text(encoding="utf-8"))

assert len(data.get("chapters", [])) == 30, "Expected exactly 30 full chapters"
assert len(data.get("keywords", [])) <= 7, "KDP allows at most seven keyword fields"
assert all(ch.get("title") and ch.get("description") and ch.get("subject") and ch.get("body") for ch in data["chapters"]), "Incomplete chapter data"

pdf = fitz.open(OUT / "manuscript_interior.pdf")
assert len(pdf) == 38, f"Expected 38 interior pages for this layout; got {len(pdf)}"
assert abs(pdf[0].rect.width / 72 - 6.0) < .01
assert abs(pdf[0].rect.height / 72 - 9.0) < .01
page_text = [p.get_text() for p in pdf]
all_text = "\n".join(page_text)
assert data["author"] in all_text
assert all(ch["title"] in all_text for ch in data["chapters"])
assert "Schnellstart" in page_text[4], "Quickstart page missing"
assert all(ch["title"] in page_text[3] for ch in data["chapters"]), "TOC does not fit on one page"
near_blank = [i + 1 for i, p in enumerate(pdf) if len(p.get_text().strip()) < 5]
assert not near_blank, f"Blank pages detected: {near_blank}"

wrap = Image.open(OUT / "cover_wrap_300dpi.png")
expected_spine = len(pdf) * .002252
expected_width = round((.125 + 6.0 + expected_spine + 6.0 + .125) * 300)
expected_height = round((9.0 + .25) * 300)
assert wrap.size == (expected_width, expected_height), f"Cover dimensions mismatch: {wrap.size}, expected {(expected_width, expected_height)}"
assert all(295 <= v <= 305 for v in wrap.info.get("dpi", (0, 0))), "Cover must be 300 DPI"

docx_path = OUT / "manuscript_editable.docx"
assert docx_path.exists(), "Editable DOCX missing"
word = Document(docx_path)
word_text = "\n".join(p.text for p in word.paragraphs)
assert data["author"] in word_text
assert all(ch["title"] in word_text for ch in data["chapters"])

with zipfile.ZipFile(OUT / "kdp_production_package.zip") as z:
    assert z.testzip() is None, "Production ZIP is corrupt"
    required = {"manuscript_interior.pdf", "manuscript_editable.docx", "cover_wrap.pdf", "cover_wrap_300dpi.png", "cover_front_300dpi.png", "metadata.txt", "qa_report.txt"}
    assert required.issubset(set(z.namelist())), f"Missing package files: {required - set(z.namelist())}"

print("PASS: 30 chapters, 38 pages, 6x9 trim, one-page TOC, quickstart, 300-DPI wrap, editable DOCX, ZIP integrity.")
