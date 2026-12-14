# heuZeit – Methodik

Welche Daten heuZeit nutzt, wofür, und wie daraus Meteogramm, Risikozeilen, heuZeit-Fenster, Trocknungsbilanz und Karten berechnet werden. Alle Schwellenwerte stehen in `js/config.js`. Stand: Dezember 2026.

Alle Zeiten werden intern in UTC abgefragt und in österreichischer Zeit (`Europe/Vienna`, MEZ/MESZ) angezeigt. Die Prognose reicht 5 Tage ab der aktuellen vollen Stunde (`prognoseTage`).

---

## 1. Datenquellen und Variablen

### 1.1 Punktprognose für den gewählten Ort (Meteogramm, heuZeit-Fenster, Trocknung)

| Modell | Zugang | Variablen (API-Name → Bedeutung) | Einheit / Hinweis |
|---|---|---|---|
| **AROME Österreich** (GeoSphere, 1 km, ca. 60 h) | GeoSphere Data Hub `nwp-v2-1h-1km` | `2t` Temperatur 2 m · `2r` rel. Feuchte 2 m · `tp` Niederschlag · `sf` Schnee · `sund` Sonnenscheindauer · `tcc` Gesamtbewölkung · `cape` CAPE · `10fg` Böen 10 m | `tp`/`sf` kommen aufsummiert und werden in Stundenwerte umgerechnet; `sund` in s/h; `10fg` m/s → ×3,6 = km/h |
| **C-LAEF** (GeoSphere-Ensemble, 1 km, ca. 60 h) | GeoSphere Data Hub `ensemble-v2-1h-1km` | `2t_p10/p50/p90` · `tp_p10/p50/p90` · `sf_p50` · `sund_p50` · `cape_p50/p90` · `10fg_p90` | Perzentile über die Ensemble-Läufe (10 %, Median, 90 %); `tp`/`sf` wie oben in Stundenwerte |
| **ICON-D2** (DWD, 2 km, 48 h) | Open-Meteo `models=icon_d2` | `temperature_2m` · `relative_humidity_2m` · `precipitation` · `rain` · `showers` · `cloud_cover_low/mid/high` · `sunshine_duration` · `is_day` · `et0_fao_evapotranspiration` · `cape` · `wind_gusts_10m` | Stundenwerte; Schnee = `precipitation − rain − showers` (mm Wasser) |
| **ECMWF IFS HRES** (9 km, 10 Tage) | Open-Meteo `models=ecmwf_ifs` | wie ICON-D2 | wie ICON-D2 |
| **INCA-Analyse** (GeoSphere, 1 km) | GeoSphere Data Hub `inca-v1-1h-1km` | `RR` Niederschlag | gemessener Niederschlag (Radar + Stationen) der 24 h vor Prognosebeginn → „Vorregen“ |

Umschalter **Modus**: Echtzeit (aktuelle Prognose) oder **Testmodus** (archivierte Vorhersage ab einem gewählten Tag, voreingestellt 20. Mai 2026, `testDatumStandard` in `js/config.js`). Im **Testmodus** kommen ICON-D2, ECMWF und AROME aus der Historical-Forecast-API von Open-Meteo (`geosphere_arome_austria`); C-LAEF gibt es dort nicht.

### 1.2 Umkreis und Zugbahn (Risikozeilen „bis 30 km“ und „Zugbahn“)

- **21 Punkte**: der Ort selbst, 8 Punkte im Ring 15 km und 12 Punkte im Ring 30 km (`umkreisRinge`).
- An allen Punkten: `precipitation` von ICON-D2 und ECMWF (Open-Meteo) und `tp` von AROME (GeoSphere).
- Am Ort: **Höhenwind 700 hPa** (`wind_speed_700hPa`, `wind_direction_700hPa`) von ICON-D2 und ECMWF IFS 0,25° (`ecmwf_ifs025`, weil `ecmwf_ifs` keine Druckflächen liefert). Der Wind in ca. 3 km Höhe steuert, woher Schauer und Wolken ziehen.

### 1.3 Weitere Daten

| Zweck | Quelle | Variablen |
|---|---|---|
| Blick in die Zukunft | ECMWF-Ensemble (51 Läufe, 0,25°, ca. 15 Tage), Open-Meteo Ensemble-API `ecmwf_ifs025` | täglich `precipitation_sum` und `temperature_2m_max` je Lauf (`_member01…50`) |
| Stationsmesswerte | GeoSphere TAWES `tawes-v1-10min`, letzte 24 h | `TL` Temperatur · `RF` rel. Feuchte · `RR` Niederschlag mm/10 min · `SO` Sonnenschein s/10 min |
| Radar | RainViewer (Zusammenschau europäischer Radare), 2 h, 10 min | fertige Bilder, Farbschema „Universal Blue“ |
| INCA-Karte | GeoSphere `inca-v1-1h-1km`, letzte 6 Stunden | `RR` (mm/h), `T2M` (für Schnee) |
| Satellit | EUMETSAT WMS, Meteosat MTG, 5 h, 10 min | tagsüber `vis06_hrfi` (sichtbar), nachts `ir105_hrfi` (Infrarot); Tag = Sonnenhöhe über 5° |
| Prognosekarten | GeoSphere `nowcast-v1-15min-1km` (`rr`), AROME `tp`, Open-Meteo ICON-D2 und ECMWF `precipitation` | Gitter: AROME/INCA ca. 13 × 13 km, ICON-D2 ca. 17 km, ECMWF 25 km, dazwischen bilinear geglättet |
| Blitze | Blitzortung.org (eingebettete Karte) | – |
| Modelllauf | GeoSphere `reference_time` (AROME, C-LAEF); Open-Meteo `…/data/{modell}/static/meta.json` → `last_run_initialisation_time` (ICON-D2, ECMWF) | – |

---

## 2. Meteogramm

Pro Stunde wird ein **Hauptmodell** gewählt: AROME, wenn es für diese Stunde Daten hat, sonst ICON-D2, sonst ECMWF.

| Element | Berechnung |
|---|---|
| Temperatur (rote Linie) | `t` des Hauptmodells; gestrichelt, sobald nicht mehr AROME |
| Temperatur-Band (hellrot) | Minimum bis Maximum aus AROME, ICON-D2, ECMWF (inkl. Hauptmodell) und C-LAEF p10 und p90 |
| Luftfeuchte (grüne Linie) | `rf` des Hauptmodells, sonst ECMWF, sonst ICON-D2 |
| Niederschlag (dunkler Balken) | `rr` des Hauptmodells (nach AROME blasser); lila = Schneeanteil |
| Niederschlags-Band (hell) | Minimum bis Maximum aus AROME, ICON-D2, ECMWF, C-LAEF p10 und p90 |
| Wolken (3 Streifen) | `cloud_cover_high/mid/low` von ICON-D2, sonst ECMWF |
| Sonne (gelber Hintergrund) | Sonnenscheindauer des Hauptmodells, sonst C-LAEF `sund_p50`, sonst ICON-D2, sonst ECMWF; Anteil der Stunde = s / 3600 |

---

## 3. Risikozeilen

Jede Zeile hat je Stunde eine Stufe: 0 = grün (kaum Risiko), 1 = gelb, 2 = orange, 3 = rot, grau = keine Daten.

Reihenfolge in drei Blöcken, jeder mit Überschrift (`RISIKO_TITEL` in `meteogramm.js`, Platz `risikoTitel`): **Regenrisiko am Ort** (ICON-D2, AROME, ECMWF, C-LAEF) · **Regenrisiko im Umkreis** (bis 30 km, Zugbahn) · **Gewitter- und Hagelrisiko am Ort (C-LAEF)** (Gewitter, Hagel).

| Zeile | Berechnung |
|---|---|
| **ICON-D2, AROME, ECMWF** | Niederschlag des Modells am Ort: gelb ab 0,1 mm/h, orange ab 0,5 mm/h, rot ab 2 mm/h (`rrStufen`) |
| **C-LAEF** | Stufe = Maximum aus (Stufe des Medians p50), (Stufe von p90 minus 1) und (gelb, sobald p90 ≥ 0,1 mm/h). Heißt: Regen nur in einigen Läufen → gelb; im Median → volle Stufe |
| **Gewitter** (C-LAEF) | gelb: CAPE p90 ≥ 300 J/kg und Niederschlag p90 ≥ 0,2 mm/h · orange: CAPE p90 ≥ 1000 und p90 ≥ 0,5 · rot: CAPE p50 ≥ 1000 und p90 ≥ 1 |
| **Hagel** (C-LAEF, grobe Abschätzung) | gelb: CAPE p90 ≥ 1000 und Niederschlag p90 ≥ 2 mm/h · orange: CAPE p90 ≥ 1500 und p90 ≥ 3 · rot: CAPE p50 ≥ 1500 und p90 ≥ 5 |
| **bis 30 km** (Block „Regen im Umkreis“) | höchster Niederschlag an den 21 Umkreispunkten (alle drei Modelle), gleiche Stufen wie oben. Zeigt Schauer und Gewitter in der Nähe |
| **Zugbahn** | Regen im Gebiet, aus dem der Höhenwind weht (ob er den Ort erreicht, ist offen). Nur Umkreispunkte im Kegel **±60°** um die Richtung, **aus der** der 700-hPa-Wind kommt (Vektormittel aus ICON-D2 und ECMWF). Anteil p = (Punkte × Modelle mit ≥ 0,1 mm/h) / (alle Punkte × Modelle im Kegel). Gelb ab 10 %, orange ab 30 %, rot ab 60 %. Bei Höhenwind unter 10 km/h zählt der ganze Umkreis |

C-LAEF liefert keine eigene Hagelgröße; Gewitter und Hagel sind daher Signale aus Labilität (CAPE) plus kräftigem Schauer.

---

## 4. heuZeit-Fenster (grün schraffiert im Meteogramm, zu kühl: gelb)

### 4.1 Trockene Stunde

Eine Stunde ist **trocken**, wenn

1. **AROME und ICON-D2** beide weniger als **0,1 mm** rechnen (es zählt der größere der beiden Werte; fehlen beide, das Hauptmodell, also ECMWF) **und**
2. weder **ECMWF** (sofern nicht schon Hauptmodell) noch der **C-LAEF-Median** mehr als **0,5 mm** zeigen.

Die zwei feinen Modelle zählen gleich, weil sie Schauer oft punktgenau, aber ein paar Kilometer oder eine Stunde daneben setzen.

### 4.2 Fenster

Zwei Arten der Eingabe:

- **Heutage** (Standard, 1 bis 4): Mähen am Tag 1 ab der gewählten Stunde, Einfahren fertig am Tag n bis zur gewählten Stunde. Beide Dropdowns stündlich **06:00 bis 22:00** (`heutageUhrzeiten`), Standard **09:00** und **20:00** (`maehenStandard`, `einfahrenStandard`). Dazwischen jede Stunde trocken, Nächte inklusive. Beispiel: 3 Heutage, 09:00 bis 20:00 = 2 × 24 + 11 = **59 Stunden**. Das Ende wird über den Kalendertag gesucht, an Tagen der Zeitumstellung also 58 oder 60 Stunden. Kein eingebauter Puffer; ein Hinweis empfiehlt, beim Einfahren mindestens 2 Stunden Puffer einzurechnen. Bei 1 Heutag muss das Einfahren nach dem Mähen liegen.
- **Stunden**: freie Stundenzahl ab dem gewählten Beginn (beliebig, 00:00, 09:00, 12:00 oder 18:00; bei „beliebig“ zu jeder vollen Stunde).

Jedes Fenster muss über die **ganze Dauer durchgehend trocken** sein.
- **Temperatur:** An **jedem Kalendertag**, den das Fenster berührt (bei Heutagen Tag 1 bis Tag n), muss die **Tageshöchsttemperatur des Hauptmodells** (größter Stundenwert von AROME, sonst ICON-D2/ECMWF, über alle verfügbaren Stunden des Tages) mindestens **15 °C** erreichen (`heufensterTmaxMin`). Trockene Fenster, die das nicht schaffen, sind **gelb schraffiert** (nur wo sie keinen grünen Bereich überlappen). Gibt es nur solche, steht dort nur „Es gibt zwar trockene Phasen, aber aufgrund des Temperaturniveaus aktuell kein geeignetes Heufenster.“ (gelber Punkt, keine Mäh-/Einfahrtermine).
- Schraffur: Bei **Heutagen** wird jedes passende Fenster auf die ganze umgebende **Trockenphase** erweitert (auch trockene Stunden vor dem Mähen und nach dem Einfahren); bei **Stunden** genau die Fenster. Überlappende Bereiche werden zusammengefasst. Die Liste nennt bei Heutagen die einzelnen Fenster Mähen → Einfahren, bei „beliebig“ die Trockenphasen.
- Hinweis in der Oberfläche: ab dem Mähzeitpunkt muss es trocken sein; ist ein späterer Mähzeitpunkt machbar, den späteren wählen.
- Luftfeuchte, Sonne, Tau und Wind fließen hier **noch nicht** ein (dafür ist der Tab „Trocknung“ da).

---

## 5. Tab „Trocknung“

Nachgebaut nach dem Heutrocknungsmodell des Deutschen Wetterdienstes: statt nur trockene Stunden zu zählen, wird ab dem Mähen eine **Trocknungsbilanz** in mm Verdunstung geführt.

### 5.1 Eingaben

| Einstellung | Werte |
|---|---|
| Verfahren | Warmbelüftung / Entfeuchter: Ziel **9,5 mm**, Luftfeuchte beim Einfahren ≤ 70 %, Feldliegezeit gelb ab 36 h, rot ab 60 h · Kaltbelüftung / Ballen: **12 mm**, ≤ 65 %, 36/60 h · Bodenheu: **16,5 mm**, ≤ 57 %, 80/120 h |
| Einfahren | Dauer in Stunden (Standard 2) |
| Puffer | trockene Zeit nach dem Einfahren (Standard 2 h) für Fehler der Modelle beim Zeitpunkt von Regen |

Gespeichert im Browser (`localStorage`).

### 5.2 Mähzeitpunkt

Für jeden Prognosetag: die erste Stunde zwischen **8 und 11 Uhr**, in der der **Taupunktabstand** (Temperatur − Taupunkt) mindestens **3 °C** beträgt. Wird das bis 11 Uhr nicht erreicht, wird um 11 Uhr gemäht und „vermutlich taunass“ vermerkt.

Taupunkt aus Temperatur und Luftfeuchte des Hauptmodells (Magnus-Formel, a = 17,62, b = 243,12 °C).

### 5.3 Stündliche Bilanz ab dem Mähen

Für jede Stunde ab dem Mähen:

1. **Verdunstung**: + ET0 der Stunde (`et0_fao_evapotranspiration`, Referenzverdunstung nach FAO-56 aus Strahlung, Temperatur, Feuchte und Wind; ICON-D2, sonst ECMWF).
   - **Vorregen**: lagen in den 24 h vor dem Mähen mehr als **5 mm** (INCA-Analyse vor Prognosebeginn, danach Hauptmodell), zählt die ET0 am Mähtag nur zu **80 %** (nasser Boden).
2. **Regen** (Wert wie bei der trockenen Stunde: Maximum aus AROME und ICON-D2, sonst ECMWF), zusammengefasst je Regenereignis:
   - Ereignis unter **0,5 mm**: kein Abzug.
   - ab 0,5 mm: Abzug = **2 × Regenmenge**.
   - ab **2,6 mm** oder **3 Stunden** Regen: Bilanz fällt auf höchstens **12 % des Ziels** zurück (Trocknung beginnt fast von vorne).
3. **Tau**: In der Nacht (`is_day = 0`) zählt eine **Taunacht**, sobald mindestens **3 Stunden** einen Taupunktabstand **≤ 2 °C** haben; dann **− 0,3 mm** (einmal pro Nacht).
4. Die Bilanz bleibt ≥ 0.

### 5.4 Einfahren und Puffer

Eingefahren wird in der ersten Stunde nach dem Mähen, in der

- die Bilanz das **Ziel** des Verfahrens erreicht hat,
- es zwischen **10 Uhr** und so spät ist, dass das Einfahren bis **20 Uhr** fertig ist,
- die **Luftfeuchte ≤ Grenzwert** des Verfahrens liegt und
- es in dieser Stunde nicht regnet.

Danach folgen die Einfahr-Stunden und der Puffer.

### 5.5 Ampel je Mähtermin

| Stufe | Gründe |
|---|---|
| **Rot** | Ziel in der Prognose nicht erreicht · Regenereignis ≥ 0,5 mm auf dem Schnittgut · Regen ≥ 0,1 mm/h im Puffer · CAPE ≥ 1500 J/kg und Regen in mindestens einem Modell · Böen ≥ 70 km/h · Feldliegezeit über dem Rot-Wert |
| **Gelb** | Regenereignis unter 0,5 mm auf dem Schnittgut · ein anderes Modell (ECMWF, C-LAEF-Median) oder C-LAEF p90 über 0,5 mm/h · CAPE ≥ 500 J/kg · Böen ≥ 50 km/h · lange Feldliegezeit · Taunacht · taunasser Mähbeginn · mehr als 10 mm Vorregen · Puffer reicht über das Prognoseende |
| **Grau** | Prognose endet, bevor das Heu trocken ist (zu kurz für eine Aussage) |
| Info (ohne Einfluss) | 5–10 mm Vorregen · Neustart nach Regen · Teil oder alles außerhalb der AROME-Reichweite |

Gezeigt werden nur grüne Mähtermine; die übrigen sind eingeklappt. CAPE und Böen kommen vom Hauptmodell, sonst ICON-D2, sonst ECMWF.

### 5.6 Herkunft der Werte

- **[B] belegt**: DWD (9,5 mm für 40 % Wasser, 16,5 mm für 20 % Wasser; Gleichgewichtsfeuchte: über 57 % Luftfeuchte nicht unter 20 % Wasser, über 66 % nicht unter 25 %; Regen unter 0,5 mm/Tag unwesentlich), KTBL (Feldliegezeiten), Agroscope, Purdue/Rotz.
- **[A] abgeleitet** und an eigenen Ernten zu prüfen: 12 mm für Kaltbelüftung, Regenabzug ×2, Neustart bei 2,6 mm, Taunacht-Abzug, Vorregen-Faktor, CAPE- und Böengrenzen.

---

## 6. Vorsichtiger Blick in die Zukunft

Für jeden Tag nach dem letzten Tag des Meteogramms, solange das ECMWF-Ensemble reicht:

- **Regenwahrscheinlichkeit** = Anteil der 51 Läufe mit Tagessumme **≥ 0,5 mm**.
- **max.** = Median der Tageshöchsttemperatur über alle Läufe.
- **Ampel**: grün bei Regenwahrscheinlichkeit < 15 % **und** max. ≥ 20 °C · gelb bei ≤ 30 % **und** max. > 15 °C · sonst rot.

---

## 7. Karten

### 7.1 Farbskala (Radar, INCA, Niederschlag pro Stunde)

Gleiche Stufen wie RainViewer „Universal Blue“, in mm/h: schwach < 0,5 · leicht 0,5–2 · mäßig 2–10 · stark 10–20 · sehr stark 20–50 · Starkregen 50–100 · Unwetter > 100. Das Radar zeigt Momentan-Intensität, INCA und Prognosekarten Stundenwerte.

### 7.2 INCA-Karte (Aktuelles Wetter)

Letzte 6 Stunden INCA-Analyse. Ein Gitterpunkt gilt als **Schnee**, wenn `T2M ≤ 1 °C`; dann lila Stufen in **cm Neuschnee pro Stunde** mit der Faustregel **1 mm Wasser ≈ 1 cm Schnee**: < 0,5 · 0,5–1 · 1–2 · 2–5 · ≥ 5 cm/h.

### 7.3 Prognosekarten

- **Modellkombi**: INCA-Nowcast (15-min-Summen, umgerechnet auf mm/h = Wert ÷ 0,25) bis zur letzten vollen Stunde des Nowcasts, danach stündlich AROME, danach ECMWF.
- **Einzelmodell**: nur INCA, AROME, ICON-D2 oder ECMWF; wählbar ist nur der Zeitraum, den das Modell abdeckt.
- **Niederschlagssumme**: Summe der Stundenfelder zwischen den beiden Reglern; eigene Skala 0,5 / 2 / 5 / 10 / 20 / 40 / 80 mm.

### 7.4 Stationen

Die 5 nächstgelegenen TAWES-Stationen (mindestens eine offizielle) zum Ort, wählbar; Temperatur und Feuchte als 10-min-Werte, Niederschlag (`RR`) und Sonnenschein (`SO`) als Stundensummen. Die laufende Stunde zeigt die Summe der bisherigen 10-min-Werte (gestrichelt). Zeitstempel = Ende des Intervalls.

## 8. Hinweis „Außerhalb des Vorhersagegebietes“

Im Echtzeitmodus erscheint unter dem Ortsfeld „⚠ Außerhalb des Vorhersagegebietes“, wenn der gewählte Ort **weder im AROME- noch im ICON-D2-Gebiet** liegt. Geprüft wird **vor** dem Laden der Daten anhand fester Gebietsgrenzen (`gebiete` in `js/config.js`, WGS84-Rechtecke), und zwar nur einmal je Ort: das Ergebnis wird mit dem Ort gespeichert.

| Modell | Breite | Länge | Quelle |
|---|---|---|---|
| AROME (und C-LAEF) | 43,0–51,5 °N | 5,03–22,57 °E | GeoSphere-Datensatz `nwp-v2-1h-1km` |
| ICON-D2 | 43,18–58,08 °N | −3,94–20,34 °E | reguläres 0,02°-Gitter des DWD |

Liegt der Ort außerhalb des AROME-Gebiets, werden AROME und C-LAEF gar nicht erst abgefragt. Die Prognose stützt sich dann auf ICON-D2 bzw. nur auf ECMWF. Als Rückfall erscheint der Hinweis auch, wenn trotz passender Grenzen weder AROME noch ICON-D2 eine einzige Temperatur liefern (z. B. in einer Ecke des gedrehten ICON-D2-Gitters). Im Testmodus wird der Hinweis nicht gezeigt, weil AROME dort grundsätzlich fehlt.
