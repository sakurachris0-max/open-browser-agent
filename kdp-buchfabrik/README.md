# KDP Buchfabrik

Isolierter Buchproduktionsbereich im Branch `automation/kdp-buchfabrik`. Der bestehende Open-Browser-Agent-Code auf `main` wird nicht verändert.

## Ablauf
1. `book.json` aus `book.template.json` erstellen und vollständig ausfüllen.
2. GitHub Actions manuell starten oder Dateien in diesem Ordner ändern.
3. Das Artefakt `kdp-production-package` aus dem Workflow herunterladen.
4. PDF und Umschlag im offiziellen KDP-Previewer prüfen.

## Automatisiert
- Satz des Manuskripts als PDF (6 x 9 Zoll)
- Umschlaggrafik mit Rückenbreite aus der tatsächlichen Seitenzahl
- Metadaten-Datei und ZIP-Paket
- technische Tests für Kapitel, Seitenformat, leere Seiten und ZIP-Integrität

## Freigabepunkte
Keine automatische KDP-Anmeldung, kein Upload und keine Veröffentlichung. Rechte, KI-Offenlegung, Preis, Steuerangaben und finale Druckvorschau müssen vor Veröffentlichung geprüft werden. Die generierte Covergrafik ist ein technischer Entwurf und muss vor Verkauf gestalterisch geprüft werden.

## Lokaler Start
```bash
pip install -r requirements.txt
python build_kdp.py
python test_build.py
```
