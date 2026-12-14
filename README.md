# heuZeit

Webapp zur Wetterprognose für die Heuernte in Österreich. Statische Seite (HTML, CSS, JavaScript ohne Build-Schritt), gedacht für GitHub Pages. Alle Wetterdaten werden direkt im Browser abgefragt.

## Funktionen (Grundgerüst)

- Ortssuche nach Name oder Postleitzahl, alternativ eigener Standort
- Eingabe der nötigen Trockenzeit (Stunden oder Tage) und des Beginns (00:00, Vormittag, Mittag, Abend)
- Meteogramm mit Wolken nach Höhe, Sonnenschein, Temperatur und Niederschlag samt Spannbreite mehrerer Modelle
- Grün schraffierte mögliche Heuernte-Fenster
- Tab „Aktuelles Wetter“: Messwerte der 5 nächsten TAWES-Stationen (Temperatur, Luftfeuchte, Niederschlag und Sonnenschein pro Stunde, letzte 24 h), Radar (RainViewer, 2 h) mit Legende, Blitzkarte (Blitzortung.org), Satellitenbild (Meteosat, VIS/IR, 5 h)
- Tab „Prognosekarten“: Niederschlag als Nowcast INCA, dann Wettermodell AROME, dann ECMWF, deutlich gekennzeichnet; Summenkarte mit frei wählbarem Zeitraum
- Tab „Trocknung“: stündliche Trocknungsbilanz ab dem Mähen (Verdunstung ET0 minus Regen und Tau, nach dem DWD-Heutrocknungsmodell) für Warmbelüftung, Kaltbelüftung/Ballen und Bodenheu; Ampel je Mähtermin, Einfahrdauer und Puffer für Modellfehler einstellbar
- Verweis auf den GeoSphere-Wetterbericht des Bundeslandes
- Info-Tab mit Datenquellen und Lesehilfe

## Datenquellen

| Modell | Quelle | Endpunkt |
|---|---|---|
| AROME Österreich (Hauptmodell) | GeoSphere Data Hub | `nwp-v2-1h-1km` |
| C-LAEF Ensemble (p10/p50/p90) | GeoSphere Data Hub | `ensemble-v2-1h-1km` |
| ICON-D2 | Open-Meteo | `models=icon_d2` |
| ECMWF IFS HRES | Open-Meteo | `models=ecmwf_ifs` |
| INCA-Nowcast (15 min, 3 h) | GeoSphere Data Hub | `nowcast-v1-15min-1km` |
| INCA-Analyse (1 h, Vorregen) | GeoSphere Data Hub | `inca-v1-1h-1km` |
| Stationsmesswerte (10 min) | GeoSphere Data Hub | `station/historical/tawes-v1-10min` |

Karten: EUMETSAT WMS (Satellit), RainViewer (Radar, nicht-kommerziell), Blitzortung.org (eingebettete Karte), OpenStreetMap.

Ortssuche: Open-Meteo Geocoding, für Postleitzahlen Nominatim (OpenStreetMap).

Open-Meteo ist kostenlos nur für nicht-kommerzielle Nutzung. GeoSphere erlaubt 5 Abfragen pro Sekunde und 240 pro Stunde.

## Lokal ansehen

`index.html` im Browser öffnen, oder im Ordner `python3 -m http.server` starten und http://localhost:8000 aufrufen.

## Aufbau

- `js/config.js` – Schwellenwerte, Endpunkte
- `js/zeit.js` – Zeit-Hilfen (österreichische Zeit)
- `js/trocknung.js` – Tab „Trocknung“: Trocknungsbilanz, Ampel, Zeitstreifen
- `js/api.js` – Ortssuche und Wetterdaten
- `js/heufenster.js` – Hauptmodell, Spannbreiten, Suche nach Trockenfenstern
- `js/meteogramm.js` – Zeichnung als SVG
- `js/karten.js` – Wetterkarten und Prognosekarten (Leaflet)
- `js/stationen.js` – Messwerte der nächsten GeoSphere-Wetterstationen
- `js/app.js` – Bedienung

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Für die Wetter- und Kartendaten gelten die Bedingungen der jeweiligen Anbieter (siehe Info-Tab, Abschnitt „Datenquellen“), u. a. Namensnennung und teils nur nicht-kommerzielle Nutzung.

## Methodik

Welche Modelle und Variablen wofür genutzt werden und wie Risikozeilen, heuZeit-Fenster und Trocknungsbilanz berechnet werden: [docs/METHODIK.md](docs/METHODIK.md).
