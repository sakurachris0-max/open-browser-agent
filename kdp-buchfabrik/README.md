# KDP Buchfabrik

Produktionsbereich für **Der Denker Christian Hauke** im Branch `automation/kdp-buchfabrik`. Der Hauptbranch des Open-Browser-Agent-Projekts wird nicht verändert.

## Aktueller Buchdatensatz

Die kanonische Datei `book.json` enthält das vollständige Buch **„30 E-Mail-Vorlagen für Handwerker“** mit 30 Kapiteln, Vorwort, Schnellstart, Beschreibung und sieben KDP-Keywords. Der Workflow akzeptiert keine Beispieldatei als Ersatz für fehlende Buchdaten.

## Automatischer Ablauf

1. Änderung an `kdp-buchfabrik/**` oder manueller Start über GitHub Actions.
2. Prüfung der Buchdaten: exakt 30 vollständige Kapitel und höchstens sieben Keywords.
3. Erzeugung von Druck-PDF, editierbarer DOCX-Datei, Vorder- und Gesamtumschlag, Metadaten und Prüfbericht.
4. Technische Qualitätsprüfung: 38 Seiten, 6 × 9 Zoll, einseitiges Inhaltsverzeichnis, Schnellstart, 300-DPI-Umschlag, DOCX-Vollständigkeit und ZIP-Integrität.
5. Bereitstellung als GitHub Actions Artifact `kdp-production-package` (30 Tage).

## Start

GitHub → Actions → **KDP Buchfabrik** → **Run workflow**.

## Lokaler Start

```bash
pip install -r requirements.txt
python build_kdp.py
python test_build.py
```

## Freigabegrenzen

Die Pipeline erzeugt Produktionsdateien, veröffentlicht aber nicht automatisch bei Amazon KDP. Vor einem Verkauf müssen Rechteinhaberschaft, redaktionelle und fachliche Richtigkeit, KDP-KI-Offenlegung, Preis, Druckvorschau und finale Freigabe geprüft werden. Der automatisch generierte Umschlag ist ein technischer Entwurf und muss visuell abgenommen werden.


## Zusätzliche Qualitätssicherung (aktualisiert)

- Betreffzeilen werden im Druck-PDF und in der DOCX-Fassung ausgegeben.
- Buchrückenbreite wird aus der tatsächlich gerenderten PDF-Seitenzahl berechnet.
- Marketingnahe Vorlagen 26–30 enthalten einen expliziten Hinweis zur Prüfung der rechtlichen Zulässigkeit und erforderlichen Einwilligung.
- Nicht bestätigte Autorenbiografien werden nicht erfunden; ohne freigegebenen Text erscheint ein neutraler Platzhalter.
- Die QA prüft PDF-Seitenränder, Cover-PDF-Abmessungen, DOCX-Vollständigkeit, Content-Review-Bericht und ZIP-Integrität.
- Ein erfolgreicher Build ist keine Freigabe zum Verkauf; Rechte, KI-Offenlegung und KDP-Previewer bleiben menschliche Freigabepunkte.


## Weitere Bücher anlegen

1. Eine Kopie von `book.template.json` als neuen Buchdatensatz vorbereiten.
2. Titel, Untertitel, Autor, Format, Einleitung, Kapitel, Beschreibung, Keywords und Kategorien eintragen.
3. `expected_chapters` auf die tatsächliche Kapitelzahl setzen.
4. Kapitel mit werblichem Charakter in `marketing_chapter_indices` eintragen und dort den Hinweis zur rechtlichen Prüfung ergänzen.
5. Den neuen Datensatz als `book.json` im eigenen Buch-Branch verwenden und den Workflow starten.

Der Generator berechnet Seitenzahl und Buchrücken aus dem tatsächlich erzeugten Innen-PDF. Die 24-Seiten-Mindestgrenze, gerade Seitenzahl, Coverabmessungen und Dokumentvollständigkeit werden automatisiert geprüft.
