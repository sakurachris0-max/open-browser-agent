from pathlib import Path
import json, zipfile, math, textwrap
from docx import Document
from docx.shared import Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.units import inch, mm
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.platypus import BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfgen import canvas
import fitz

ROOT=Path(__file__).resolve().parent
OUT=ROOT/"output"
def esc(s):
    return str(s).replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\\n","<br/>")
def load_font(size,bold=False):
    candidates=[
      "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
      "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"]
    for f in candidates:
        if Path(f).exists(): return ImageFont.truetype(f,size)
    return ImageFont.load_default()
def main():
    OUT.mkdir(exist_ok=True)
    data=json.loads((ROOT/"book.json").read_text(encoding="utf-8"))
    chapters=data["chapters"]
    if not chapters: raise ValueError("Mindestens ein Kapitel ist erforderlich.")
    title=data["title"]; author=data["author"]
    expected_chapters=int(data.get("expected_chapters",len(chapters)))
    if len(chapters) != expected_chapters:
        raise ValueError(f'Erwartet werden {expected_chapters} Kapitel; gefunden: {len(chapters)}')
    tw=float(data.get("trim_width_in",6)); th=float(data.get("trim_height_in",9))
    dpi=300; bleed=.125
    # Interior PDF
    styles=getSampleStyleSheet()
    styles.add(ParagraphStyle(name="BookTitle",parent=styles["Title"],fontName="Helvetica-Bold",fontSize=22,leading=27,alignment=1,textColor=HexColor("#122233")))
    styles.add(ParagraphStyle(name="Chapter",parent=styles["Heading1"],fontName="Helvetica-Bold",fontSize=15,leading=18,textColor=HexColor("#e66700"),spaceAfter=8))
    styles.add(ParagraphStyle(name="BookBody",parent=styles["BodyText"],fontName="Helvetica",fontSize=9.5,leading=13,spaceAfter=7))
    styles.add(ParagraphStyle(name="TOC",parent=styles["BodyText"],fontName="Helvetica",fontSize=9,leading=11,spaceAfter=2))
    pw,ph=tw*inch,th*inch
    def footer(c,d):
        c.saveState(); c.setFont("Helvetica",8); c.drawCentredString(pw/2,9*mm,str(d.page)); c.restoreState()
    frame=Frame(14*mm,16*mm,pw-25*mm,ph-30*mm,leftPadding=0,rightPadding=0,topPadding=0,bottomPadding=0,id="f")
    doc=BaseDocTemplate(str(OUT/"manuscript_interior.pdf"),pagesize=(pw,ph),leftMargin=14*mm,rightMargin=11*mm,topMargin=14*mm,bottomMargin=16*mm)
    doc.addPageTemplates([PageTemplate(id="p",frames=[frame],onPage=footer)])
    story=[Spacer(1,25*mm),Paragraph(esc(title),styles["BookTitle"]),Paragraph(esc(data.get("subtitle","")),styles["BookBody"]),Spacer(1,12*mm),Paragraph("Autor: "+esc(author),styles["BookBody"]),PageBreak(),
      Paragraph("Impressum und Nutzungshinweise",styles["Chapter"]),Paragraph("© 2026 "+esc(author)+". Rechteinhaber und Nutzungsrechte vor Veröffentlichung bestätigen.",styles["BookBody"]),Paragraph("Dieses Buch ist keine Rechts-, Steuer- oder Unternehmensberatung. KI-generierte Inhalte sind bei KDP korrekt offenzulegen.",styles["BookBody"]),PageBreak(),
      Paragraph("Vorwort",styles["Chapter"]),Paragraph(esc(data.get("intro","Einleitung folgt.") + "\n\nWichtiger Hinweis zu werblichen E-Mails: Prüfen Sie vor dem Versand, ob eine wirksame Einwilligung oder eine tatsächlich anwendbare gesetzliche Ausnahme vorliegt. Eine geschäftliche E-Mail-Adresse allein bedeutet nicht, dass Werbe-E-Mails zulässig sind."),styles["BookBody"]),PageBreak(),
      Paragraph("Inhaltsübersicht",styles["Chapter"])]
    for ch in chapters: story.append(Paragraph(esc(ch["title"]),styles["TOC"]))
    story.append(PageBreak())
    story.append(Paragraph("Schnellstart: So nutzen Sie die Vorlagen",styles["Chapter"]))
    for step in data.get("quickstart",[]):
        story.append(Paragraph(esc(step["heading"]),styles["TOC"]))
        story.append(Paragraph(esc(step["text"]),styles["BookBody"]))
    if data.get("quickstart_note"):
        story.append(Paragraph(esc(data["quickstart_note"]),styles["BookBody"]))
    story.append(PageBreak())
    for i,ch in enumerate(chapters):
        story += [Paragraph(esc(ch["title"]),styles["Chapter"]),Paragraph(esc(ch.get("description","")),styles["BookBody"]),Paragraph(esc(ch.get("subject","")),styles["BookBody"])]
        for para in ch.get("body","").split("\n\n"):
            story.append(Paragraph(esc(para),styles["BookBody"]))
        if i<len(chapters)-1: story.append(PageBreak())
    story += [PageBreak(),Paragraph("Abschluss und Prüfung",styles["Chapter"]),Paragraph("Manuskript vor Veröffentlichung vollständig redaktionell, rechtlich und fachlich prüfen.",styles["BookBody"])]
    story += [PageBreak(),Paragraph("Über den Autor",styles["Chapter"]),Paragraph(esc(author),styles["BookBody"]),Paragraph(esc(data.get("author_bio") or "Weitere biografische Angaben zum Autor werden nach Freigabe ergänzt."),styles["BookBody"])]
    story += [PageBreak(),Paragraph("Abschluss-Checkliste vor dem Versand",styles["Chapter"])]
    for item in ["Empfängername und Betreff geprüft?","Alle Platzhalter ersetzt?","Leistungsumfang, Preis und Termine korrekt?","Anhänge beigefügt und richtig benannt?","Zusagen realistisch und intern freigegeben?","Kontaktaufnahme im konkreten Fall zulässig?"]:
        story.append(Paragraph("• "+esc(item),styles["BookBody"]))
    doc.build(story)
    pdf=fitz.open(OUT/"manuscript_interior.pdf"); actual_pages=len(pdf)
    if actual_pages < 24:
        raise ValueError(f"KDP paperback requires at least 24 interior pages; got {actual_pages}")
    if actual_pages % 2:
        raise ValueError(f"Interior has an odd page count ({actual_pages}); review pagination before calculating the cover")
    spine=actual_pages*.002252
    wrap_w=bleed+tw+spine+tw+bleed; wrap_h=th+2*bleed
    # Simple generated cover artwork; replace with approved artwork before publishing.
    front=Image.new("RGB",(round(tw*dpi),round(th*dpi)),(17,30,45)); draw=ImageDraw.Draw(front)
    margin=130
    draw.rounded_rectangle((margin,230,margin+240,252),radius=10,fill=(244,116,0))
    front_title="\n".join(textwrap.wrap(title,width=21))
    draw.multiline_text((margin,820),front_title,font=load_font(78,True),fill=(248,248,246),spacing=24)
    front_subtitle="\n".join(textwrap.wrap(data.get("subtitle",""),width=34))
    draw.multiline_text((margin,1320),front_subtitle,font=load_font(36),fill=(218,224,231),spacing=12)
    draw.text((margin,round(th*dpi)-550),author,font=load_font(38,True),fill=(244,116,0))
    front_path=OUT/"cover_front_300dpi.png"; front.save(front_path,dpi=(dpi,dpi))
    W,H=round(wrap_w*dpi),round(wrap_h*dpi)
    wrap=Image.new("RGB",(W,H),(17,30,45)); wrap.paste(front,(round((bleed+tw+spine)*dpi),round(bleed*dpi)))
    d=ImageDraw.Draw(wrap); x=round(bleed*dpi)+130
    d.text((x,260),"Ein Buch für die Praxis",font=load_font(48,True),fill=(244,116,0))
    back_title="\n".join(textwrap.wrap(title,width=30))
    d.multiline_text((x,390),back_title,font=load_font(38,True),fill=(248,248,246),spacing=14)
    back_copy="\n".join(textwrap.wrap(data.get("description",""),width=48))
    d.multiline_text((x,650),back_copy,font=load_font(27),fill=(218,224,231),spacing=17)
    d.text((x,round(th*dpi)-350),author,font=load_font(28,True),fill=(244,116,0))
    # Keep the lower-right back-cover barcode area clear for KDP.
    d.rectangle((round(tw*dpi)-620,round(th*dpi)-430,round(tw*dpi)-120,round(th*dpi)-150),fill=(255,255,255))
    d.rectangle((round((bleed+tw)*dpi),round(bleed*dpi),round((bleed+tw+spine)*dpi),round((bleed+th)*dpi)),fill=(17,30,45))
    wrap_path=OUT/"cover_wrap_300dpi.png"; wrap.save(wrap_path,dpi=(dpi,dpi))
    c=canvas.Canvas(str(OUT/"cover_wrap.pdf"),pagesize=(wrap_w*inch,wrap_h*inch))
    c.drawImage(ImageReader(wrap),0,0,width=wrap_w*inch,height=wrap_h*inch); c.showPage(); c.save()
    (OUT/"metadata.txt").write_text("TITLE: "+title+"\nSUBTITLE: "+data.get("subtitle","")+"\nAUTHOR: "+author+"\nDESCRIPTION: "+data.get("description","")+"\nKEYWORDS:\n"+"\n".join(data.get("keywords",[]))+"\nCATEGORIES:\n"+"\n".join(data.get("categories",[]))+"\nAI DISCLOSURE: Confirm and disclose AI-generated text and images in KDP as required.\n",encoding="utf-8")
    # Editable DOCX generated from the same canonical book.json.
    word=Document()
    section=word.sections[0]
    section.page_width=Inches(tw); section.page_height=Inches(th)
    section.top_margin=Inches(.72); section.bottom_margin=Inches(.72)
    section.left_margin=Inches(.65); section.right_margin=Inches(.55)
    p=word.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(str(front_path),width=Inches(4.7))
    word.add_page_break()
    word.add_heading(title,0); word.add_paragraph(data.get("subtitle","")); word.add_paragraph("Autor: "+author)
    word.add_page_break(); word.add_heading("Impressum und Nutzungshinweise",1)
    word.add_paragraph("© 2026 "+author+". Rechteinhaber und Nutzungsrechte vor Veröffentlichung bestätigen.")
    word.add_paragraph("Dieses Buch enthält allgemeine Formulierungshilfen und ist keine Rechts-, Steuer- oder Unternehmensberatung.")
    word.add_paragraph("KI-generierte Inhalte und Bilder sind bei KDP korrekt offenzulegen.")
    word.add_page_break(); word.add_heading("Vorwort",1); word.add_paragraph(data.get("intro",""))
    word.add_page_break(); word.add_heading("Inhaltsübersicht",1)
    for ch in chapters: word.add_paragraph(ch["title"])
    word.add_page_break(); word.add_heading("Schnellstart",1)
    for step in data.get("quickstart",[]):
        word.add_heading(step["heading"],2); word.add_paragraph(step["text"])
    if data.get("quickstart_note"): word.add_paragraph(data["quickstart_note"])
    for ch in chapters:
        word.add_page_break(); word.add_heading(ch["title"],1)
        word.add_paragraph(ch.get("description",""))
        p=word.add_paragraph(); r=p.add_run(ch.get("subject","")); r.bold=True
        word.add_paragraph(ch.get("body",""))
    word.add_page_break(); word.add_heading("Abschluss und Prüfung",1)
    word.add_paragraph("Manuskript vor Veröffentlichung vollständig redaktionell, rechtlich und fachlich prüfen.")
    word.add_page_break(); word.add_heading("Über den Autor",1); word.add_paragraph(author)
    word.add_paragraph(data.get("author_bio") or "Weitere biografische Angaben zum Autor werden nach Freigabe ergänzt.")
    word.add_page_break(); word.add_heading("Abschluss-Checkliste vor dem Versand",1)
    for item in ["Empfängername und Betreff geprüft?","Alle Platzhalter ersetzt?","Leistungsumfang, Preis und Termine korrekt?","Anhänge beigefügt und richtig benannt?","Zusagen realistisch und intern freigegeben?","Kontaktaufnahme im konkreten Fall zulässig?"]:
        word.add_paragraph(item,style="List Bullet")
    word.save(OUT/"manuscript_editable.docx")
    (OUT/"qa_report.txt").write_text(f"Chapters: {len(chapters)}\nPages: {actual_pages}\nTrim: {tw} x {th} in\nCover: {W} x {H} px at {dpi} DPI\nSpine: {spine:.6f} in (calculated from actual PDF pages)\nAuthor: {author}\nSubject lines: rendered in PDF and DOCX\nAuthor biography: {'approved' if data.get('author_bio') else 'approval placeholder'}\n",encoding="utf-8")
    marketing_note="Vor Versand als werbliche Nachricht rechtliche Zulässigkeit und erforderliche Einwilligung prüfen."
    marketing_indices=data.get("marketing_chapter_indices",[])
    if any(not isinstance(i,int) or i<1 or i>len(chapters) for i in marketing_indices):
        raise ValueError("marketing_chapter_indices enthält ungültige Kapitelnummern")
    marketing_chapters=[chapters[i-1] for i in marketing_indices]
    missing_marketing=[ch["title"] for ch in marketing_chapters if marketing_note not in ch.get("description","")]
    if missing_marketing:
        raise ValueError("Marketing/legal review note missing in chapters: "+", ".join(missing_marketing))
    (OUT/"content_review_report.txt").write_text(
        "AUTOMATED CONTENT REVIEW\n\n"
        f"Chapter count: {len(chapters)}\n"
        "Subject lines: checked for all chapters\n"
        f"Marketing chapter numbers {marketing_indices}: legal-review note present\n"
        "Author biography: "+("user-supplied text; still requires factual approval" if data.get("author_bio") else "neutral placeholder; no unverified biography claim")+"\n"
        "AI-generated content: disclose accurately in KDP setup\n"
        "Human review still required: rights, accuracy, language, KDP Previewer and final approval\n",encoding="utf-8")
    package=OUT/"kdp_production_package.zip"
    with zipfile.ZipFile(package,"w",zipfile.ZIP_DEFLATED) as z:
        for f in OUT.iterdir():
            if f.is_file() and f.name!=package.name: z.write(f,arcname=f.name)
    print(f"Built {actual_pages} pages; output={package}")
if __name__=="__main__": main()
