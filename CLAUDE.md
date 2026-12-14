# Hinweise für die Arbeit an heuZeit

- Sprache: Oberfläche, Texte und Kommentare auf Deutsch.
- **Bei jeder Änderung prüfen und bei Bedarf mitändern:**
  - den **Info-Tab** in `index.html` (Erklärungen, Modelltabelle, Kriterien, Datenquellen, Datenschutzerklärung mit allen Drittdiensten),
  - die **Methodik-Datei** `docs/METHODIK.md` (Daten, Variablen, Schwellen, Berechnungen).
  Neue Schwellenwerte gehören nach `js/config.js` und in beide Texte.
- Neue externe Dienste (APIs, Karten, Skripte) immer in Datenquellen **und** Datenschutzerklärung eintragen.
- **Cache:** Bei jeder Änderung an CSS/JS die Versionsnummer `?v=JJJJMMTTHHMM` an allen `css/`- und `js/`-Einbindungen in `index.html` hochzählen, sonst zeigen Browser (v. a. Safari/iPhone) bis zu 10 Minuten die alte Version.
