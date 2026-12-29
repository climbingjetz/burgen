# Burgen-Erfassung

Web-App (PWA) zum Erfassen von Burgen – am PC und im Gelände auf dem Handy.

## Starten (Entwicklung)

```powershell
cd burgen
npm install
npm run dev
```

Dann im Browser http://localhost:5173 öffnen.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/fields.js` | **Datenmodell** – alle Felder, Abschnitte und Kataloge. Neue Felder hier ergänzen. |
| `src/katalogSeed.js` | Startwerte der Kataloge (nur beim ersten Start) |
| `src/datenbanken.js` | Mehrere Datenbanken (Burgen, Besondere Bauwerke, selbst angelegte): Liste, Speicherorte, Bezeichnungen |
| `src/store.js` | Lokale Speicherschicht (IndexedDB, offline) |
| `src/sync.js` | Abgleich lokal ⇄ Google Drive |
| `src/google/` | Google-Anmeldung, Drive/Sheets-Zugriff, Tabellenformat |
| `src/views/` | Seiten: Liste, Bearbeiten, Feld-Erfassung, Karte, Kataloge, Daten |
| `src/components/` | GPS-Button, Kartenauswahl, Bilder, Katalog-Auswahl |
| `src/utils/export.js` | CSV-, GPX- und GeoJSON-Export |

## Stand

- [x] Erfassen/Bearbeiten aller Felder, Kataloge mit Pflege
- [x] Feld-Erfassung mit GPS (Genauigkeitsanzeige), Kamera, Offline-Speicherung
- [x] 1–4 Bilder je Burg, automatische Verkleinerung, GPS aus Foto-EXIF
- [x] Karte (Straße / Topo / Luftbild), Position per Klick setzen
- [x] Export CSV / GPX / GeoJSON (alle, Auswahl, einzeln), Datensicherung
- [x] QGIS-Paket (ZIP): GeoPackage mit eingebautem Stil (Beschriftung, Formular, Auswahllisten, Bilder) + Projekt – `src/utils/geopackage.js`, `src/utils/qgisStil.js`
- [x] Textdokument (ODT) für LibreOffice/Word – `src/utils/odt.js`
- [x] Zusatzdateien je Burg (Notizen, Sprachnotizen, Videos, Dokumente) – zuerst lokal, dann Drive (fortsetzbarer Upload)
- [x] Reiter Pflege: automatische Sicherung (DB 2×/Tag, 10 Generationen; Bilder 1×/Tag, 4 Generationen), Datenqualität, Statistik – `src/sicherung.js`
- [x] PDF-Datenblatt (einzeln aus dem Formular, mehrere aus der Liste) – `src/utils/pdf.js`
- [x] Mehrere Datenbanken mit gleicher Maske und getrennten Daten, Umschalter in der Kopfzeile, neue anlegen unter Verwaltung – `src/datenbanken.js`, `src/views/VerwaltungView.vue`
- [x] Eigene Felder je Datenbank (außer Burgen) – `src/eigeneFelder.js`, `src/views/FelderView.vue`
- [x] Versionsnummer in der Kopfzeile – kommt aus `package.json`, dort bei jeder Veröffentlichung erhöhen
- [x] Papierkorb: gelöschte Burgen 14 Tage auf allen Geräten wiederherstellbar, danach automatisch endgültig gelöscht – `src/views/PapierkorbView.vue`
- [x] Status-Übersicht (Wolke oben): Vergleich dieses Geräts mit der Cloud, Stand aller Geräte – `src/views/StatusView.vue`, `src/geraete.js`
- [x] Land, Region, Landkreis und Gemeinde aus den Koordinaten (Nominatim/OpenStreetMap, höchstens 1 Anfrage/s) – `src/lage.js`
- [x] Klappbare Bereiche im Formular, Zustand wird je Gerät gemerkt – `src/composables/abschnitte.js`
- [x] Links je Burg und Wikipedia-Vorschlag mit Bestätigung – `src/wikipedia.js`
- [x] Google Sheets / Drive-Abgleich – Einrichtung siehe [GOOGLE-EINRICHTUNG.md](GOOGLE-EINRICHTUNG.md)
- [x] Konfigurierbarer Kompaktmodus (Feld → ⚙ Felder), wird über Drive abgeglichen
- [x] Veröffentlichung über GitHub Pages vorbereitet – Anleitung siehe [VEROEFFENTLICHEN.md](VEROEFFENTLICHEN.md)
