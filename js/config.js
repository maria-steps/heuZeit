// heuZeit – zentrale Einstellungen
window.HZ = window.HZ || {};

HZ.config = {
  zeitzone: 'Europe/Vienna',
  prognoseTage: 5,

  // Schwellen für eine "trockene" Stunde (mm pro Stunde)
  trockenHauptmodell: 0.1, // Hauptmodell muss darunter liegen
  trockenAndere: 0.5,      // kein anderes Modell darf darüber liegen

  // Beginn des Trocken-Fensters je Auswahl (Stunde in österreichischer Zeit)
  startZeiten: { 0: '00:00', 9: 'Vormittag', 12: 'Mittag', 18: 'Abend' },

  // Heutage: Mähen am Tag 1 ab der gewählten Stunde, Einfahren am letzten Tag fertig bis zur gewählten Stunde (österr. Zeit)
  heutageUhrzeiten: [6, 22],   // wählbar von/bis (stündlich)
  maehenStandard: 9,
  einfahrenStandard: 20,

  // Heufenster: an jedem Tag des Fensters muss die Tageshöchsttemperatur (Hauptmodell) mindestens so hoch sein (°C).
  // Trockene, aber zu kühle Fenster werden gelb schraffiert.
  heufensterTmaxMin: 15,

  cacheMinuten: 15,

  // Heutrocknung (Tab „Trocknung“). Quellen und Begründung im Info-Tab.
  // ziel: nötige Verdunstung ab dem Mähen in mm (DWD: 40 % Wasser = 9,5 mm, 20 % Wasser = 16,5 mm)
  // rfMax: höchste Luftfeuchte beim Einfahren (DWD: über 57 % kann Gras nicht unter 20 % Wasser trocknen)
  // feldStundenGut / feldStundenMax: ab wann die Feldliegezeit gelb bzw. rot wird
  trocknung: {
    verfahren: {
      warm: { name: 'Warmbelüftung / Entfeuchter', ziel: 9.5, rfMax: 70, feldStundenGut: 36, feldStundenMax: 60 },
      kalt: { name: 'Kaltbelüftung / Ballentrocknung', ziel: 12, rfMax: 65, feldStundenGut: 36, feldStundenMax: 60 },
      boden: { name: 'Bodenheu (ohne Belüftung)', ziel: 16.5, rfMax: 57, feldStundenGut: 80, feldStundenMax: 120 },
    },
    maehenVon: 8, maehenBis: 11,     // frühestes / spätestes Mähen (österr. Zeit)
    maehenTauAbstand: 3,             // Taupunktabstand in K, ab dem der Bestand abgetrocknet gilt
    einfahrenVon: 10, einfahrenBis: 20, // Einfahren beginnt frühestens um 10 Uhr und ist spätestens um 20 Uhr fertig
    regenIgnorieren: 0.5,            // Regenereignis darunter bremst kaum (DWD)
    regenFaktor: 2,                  // Abzug = Faktor × Regenmenge
    regenNeustart: 2.6,              // ab dieser Menge: Bilanz auf 12 % des Ziels zurück (DWD-Beispiel)
    tauAbstand: 2, tauStunden: 3, tauAbzug: 0.3, // Taunacht: mind. 3 Nachtstunden mit Taupunktabstand ≤ 2 K
    vorregenGrenze: 5, vorregenFaktor: 0.8,       // > 5 mm in 24 h vor dem Mähen: Mähtag trocknet 20 % langsamer
    capeGelb: 500, capeRot: 1500,    // J/kg
    boeenGelb: 50, boeenRot: 70,     // km/h
    risikoAndere: 0.5,               // anderes Modell oder C-LAEF p90 über diesem Wert (mm/h): gelb
  },

  // Risikozeilen unter dem Meteogramm
  risiko: {
    umkreisRinge: [[15, 8], [30, 12]],   // [km, Punkte]: Mittelpunkt + Ringe = 21 Punkte
    rrStufen: [0.1, 0.5, 2],             // mm/h: ab hier gelb / orange / rot
    // Gewitter aus C-LAEF: CAPE (J/kg) zusammen mit Niederschlag p90 (mm/h)
    gewitter: [{ cape90: 300, rr90: 0.2 }, { cape90: 1000, rr90: 0.5 }, { cape50: 1000, rr90: 1 }],
    // Hagel (grobe Abschätzung): viel CAPE und kräftiger Schauer
    hagel: [{ cape90: 1000, rr90: 2 }, { cape90: 1500, rr90: 3 }, { cape50: 1500, rr90: 5 }],
    farben: ['#ffe066', '#ff922b', '#e03131'],
    gruen: '#8ce99a',                    // kaum Risiko (Stufe 0)
    // Stromaufwärts: Umkreispunkte im Kegel ±kegelGrad um die Herkunftsrichtung des 700-hPa-Winds
    kegelGrad: 60,
    windSchwach: 10,                     // km/h: darunter keine klare Zugrichtung -> ganzer Umkreis
    wahrscheinlichkeitStufen: [0.1, 0.3, 0.6],  // Anteil Punkte×Modelle mit Regen >= rrStufen[0]: gelb / orange / rot
  },

  // Nummer des Bundeslands auf www.geosphere.at (Link .../de#cut=N öffnet die Prognose dafür)
  geosphereBundesland: {
    Wien: 1, Burgenland: 2, 'Niederösterreich': 3, 'Oberösterreich': 4, Steiermark: 5,
    Salzburg: 6, 'Kärnten': 7, Tirol: 8, Vorarlberg: 9,
  },

  // Rechengebiete der feinen Modelle (WGS84, Rechteck). Liegt der Ort in keinem davon,
  // erscheint sofort „Außerhalb des Vorhersagegebietes“; außerhalb AROME werden AROME/C-LAEF nicht abgefragt.
  // AROME/C-LAEF: GeoSphere-Datensatz nwp-v2-1h-1km. ICON-D2: reguläres 0,02°-Gitter des DWD.
  gebiete: {
    arome: { latMin: 43.0, latMax: 51.5, lonMin: 5.03, lonMax: 22.57 },
    iconD2: { latMin: 43.18, latMax: 58.08, lonMin: -3.94, lonMax: 20.34 },
  },

  // Voreingestelltes Datum im Testmodus
  testDatumStandard: '2026-05-20',

  api: {
    openMeteo: 'https://api.open-meteo.com/v1/forecast',
    openMeteoArchiv: 'https://historical-forecast-api.open-meteo.com/v1/forecast',
    geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
    nominatim: 'https://nominatim.openstreetmap.org/search',
    geosphere: 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast',
    geosphereAnalyse: 'https://dataset.api.hub.geosphere.at/v1/timeseries/historical',
    incaDataset: 'inca-v1-1h-1km',     // Analyse aus Radar + Stationen, für den Vorregen
    aromeDataset: 'nwp-v2-1h-1km',
    claefDataset: 'ensemble-v2-1h-1km',
    nowcastDataset: 'nowcast-v1-15min-1km',
  },
};
