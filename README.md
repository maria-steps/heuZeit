# heuZeit

Webapp zur Wetterprognose für die Heuernte in Österreich. Statische Seite (HTML, CSS, JavaScript ohne Build-Schritt), gedacht für GitHub Pages. Alle Wetterdaten werden direkt im Browser abgefragt.

## Funktionen (Grundgerüst)

- Ortssuche nach Name oder Postleitzahl, alternativ eigener Standort
- Eingabe der nötigen Trockenzeit (Stunden oder Tage) und des Beginns (00:00, Vormittag, Mittag, Abend)
- Meteogramm mit Wolken nach Höhe, Sonnenschein, Temperatur und Niederschlag samt Spannbreite mehrerer Modelle
- Grün schraffierte mögliche Heuernte-Fenster
- Info-Tab mit Datenquellen und Lesehilfe

## Datenquellen

| Modell | Quelle | Endpunkt |
|---|---|---|
| AROME Österreich (Hauptmodell) | GeoSphere Data Hub | `nwp-v2-1h-1km` |
| C-LAEF Ensemble (p10/p50/p90) | GeoSphere Data Hub | `ensemble-v2-1h-1km` |
| ICON-D2 | Open-Meteo | `models=icon_d2` |
| ECMWF IFS HRES | Open-Meteo | `models=ecmwf_ifs` |

Ortssuche: Open-Meteo Geocoding, für Postleitzahlen Nominatim (OpenStreetMap).

Open-Meteo ist kostenlos nur für nicht-kommerzielle Nutzung. GeoSphere erlaubt 5 Abfragen pro Sekunde und 240 pro Stunde.

## Lokal ansehen

`index.html` im Browser öffnen, oder im Ordner `python3 -m http.server` starten und http://localhost:8000 aufrufen.

## Aufbau

- `js/config.js` – Schwellenwerte, Endpunkte
- `js/zeit.js` – Zeit-Hilfen (österreichische Zeit)
- `js/api.js` – Ortssuche und Wetterdaten
- `js/heufenster.js` – Hauptmodell, Spannbreiten, Suche nach Trockenfenstern
- `js/meteogramm.js` – Zeichnung als SVG
- `js/app.js` – Bedienung
