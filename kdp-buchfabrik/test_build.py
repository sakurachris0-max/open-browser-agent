from pathlib import Path
import json, zipfile
import fitz
from PIL import Image
from docx import Document

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output"
data = json.loads((ROOT / "book.json").read_text(encoding="utf-8"))

assert len(data.get("chapters", [])) == int(data.get("expected_chapters", len(data.get("chapters", [])))), "Chapter count does not match expected_chapters"
assert len(data.get("chapters", [])) > 0, "At least one chapter is required"
assert len(data.get("keywords", [])) <= 7, "KDP allows at most seven keyword fields"
assert all(ch.get("title") and ch.get("description") and ch.get("subject") and ch.get("body") for ch in data["chapters"]), "Incomplete chapter data"

tw=float(data.get("trim_width_in",6.0)); th=float(data.get("trim_height_in",9.0))
pdf = fitz.open(OUT / "manuscript_interior.pdf")
assert len(pdf) >= 24, f"KDP paperback requires at least 24 interior pages; got {len(pdf)}"
assert len(pdf) % 2 == 0, f"Interior page count must be even; got {len(pdf)}"
assert abs(pdf[0].rect.width / 72 - tw) < .01
assert abs(pdf[0].rect.height / 72 - th) < .01
page_text = [p.get_text() for p in pdf]
all_text = "\n".join(page_text)
assert data["author"] in all_text
assert all(ch["title"] in all_text for ch in data["chapters"])
assert all(ch["subject"] in all_text for ch in data["chapters"]), "A subject line is missing from the print PDF"
assert "Weitere biografische Angaben zum Autor werden nach Freigabe ergänzt." in all_text or data.get("author_bio") in all_text, "Author bio must be approved or use the neutral placeholder"
assert "Wichtiger Hinweis zu werblichen E-Mails" in page_text[2], "Foreword legal caution missing"
for chapter_number in data.get("marketing_chapter_indices", []):
    ch=data["chapters"][chapter_number-1]
    assert "rechtliche Zulässigkeit und erforderliche Einwilligung prüfen." in ch["description"], f"Marketing review note missing: {ch['title']}"
assert any("Schnellstart" in page for page in page_text), "Quickstart page missing"
normalized_text = " ".join(all_text.split())
assert all(normalized_text.count(" ".join(ch["title"].split())) >= 2 for ch in data["chapters"]), "A chapter title is missing from the TOC or chapter body"
near_blank = [i + 1 for i, p in enumerate(pdf) if len(p.get_text().strip()) < 5]
assert not near_blank, f"Blank pages detected: {near_blank}"

wrap = Image.open(OUT / "cover_wrap_300dpi.png")
expected_spine = len(pdf) * .002252
expected_width = round((.125 + tw + expected_spine + tw + .125) * 300)
expected_height = round((th + .25) * 300)
assert wrap.size == (expected_width, expected_height), f"Cover dimensions mismatch: {wrap.size}, expected {(expected_width, expected_height)}"
assert all(295 <= v <= 305 for v in wrap.info.get("dpi", (0, 0))), "Cover must be 300 DPI"

docx_path = OUT / "manuscript_editable.docx"
assert docx_path.exists(), "Editable DOCX missing"
word = Document(docx_path)
word_text = "\n".join(p.text for p in word.paragraphs)
assert data["author"] in word_text
assert all(ch["title"] in word_text for ch in data["chapters"])
assert all(ch["subject"] in word_text for ch in data["chapters"]), "A subject line is missing from the editable DOCX"

cover_pdf = fitz.open(OUT / "cover_wrap.pdf")
expected_spine = len(pdf) * .002252
expected_cover_width_in = .125 + tw + expected_spine + tw + .125
expected_cover_height_in = th + .25
assert abs(cover_pdf[0].rect.width / 72 - expected_cover_width_in) < .01, "Cover PDF width does not match actual interior page count"
assert abs(cover_pdf[0].rect.height / 72 - expected_cover_height_in) < .01, "Cover PDF height mismatch"
for page_no, page in enumerate(pdf, 1):
    for block in page.get_text("blocks"):
        x0, y0, x1, y1 = block[:4]
        assert x0 >= -0.5 and y0 >= -0.5 and x1 <= page.rect.width + 0.5 and y1 <= page.rect.height + 0.5, f"Text outside PDF page bounds on page {page_no}"

assert (OUT / "content_review_report.txt").exists(), "Content review report missing"
with zipfile.ZipFile(OUT / "kdp_production_package.zip") as z:
    assert z.testzip() is None, "Production ZIP is corrupt"
    required = {"manuscript_interior.pdf", "manuscript_editable.docx", "cover_wrap.pdf", "cover_wrap_300dpi.png", "cover_front_300dpi.png", "metadata.txt", "qa_report.txt", "content_review_report.txt"}
    assert required.issubset(set(z.namelist())), f"Missing package files: {required - set(z.namelist())}"

print(f"PASS: {len(data['chapters'])} chapters, {len(pdf)} pages, {tw}x{th} trim, subject lines, legal review notes, actual-page spine, cover PDF, editable DOCX, content report, ZIP integrity.")
