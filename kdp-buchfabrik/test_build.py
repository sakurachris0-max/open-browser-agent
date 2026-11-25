from pathlib import Path
import json, zipfile, fitz
from PIL import Image
ROOT=Path(__file__).resolve().parent; OUT=ROOT/"output"
data=json.loads((ROOT/"book.json").read_text(encoding="utf-8"))
assert data["chapters"], "No chapters"
pdf=fitz.open(OUT/"manuscript_interior.pdf")
assert len(pdf)%2==0, f"Expected even page count, got {len(pdf)}"
assert abs(pdf[0].rect.width/72-6)<.01 and abs(pdf[0].rect.height/72-9)<.01
text="\n".join(p.get_text() for p in pdf)
assert data["author"] in text
assert all(c["title"] in text for c in data["chapters"])
# A page is blank only when it contains virtually no extractable text.
blank=[i+1 for i,p in enumerate(pdf) if len(p.get_text().strip())<5]
assert not blank, f"Truly blank pages: {blank}"
img=Image.open(OUT/"cover_wrap_300dpi.png")
assert img.size[0]>3000 and img.size[1]>2500
assert all(295<=v<=305 for v in img.info.get("dpi",(0,0))), "Cover DPI not 300"
with zipfile.ZipFile(OUT/"kdp_production_package.zip") as z: assert z.testzip() is None
print("PASS: manuscript, 6x9 trim, chapters, cover resolution, ZIP integrity")
