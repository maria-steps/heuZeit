// heuZeit – Bedienung
(() => {
  const $ = (s) => document.querySelector(s);
  const { STUNDE, zeitLabel, teile } = HZ.zeit;
  let gewaehlt = null; // { name, zusatz, lat, lon }
  HZ.app = { ort: () => gewaehlt };

  // ---------- Tabs ----------
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => {
      x.classList.toggle('active', x === b);
      x.setAttribute('aria-selected', x === b);
    });
    document.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = p.id !== `tab-${b.dataset.tab}`; });
    if (b.dataset.tab !== 'trocknung') HZ.karten.zeige(b.dataset.tab);
  }));

  // Links in der Fußzeile: Info-Tab öffnen und zum Abschnitt springen
  document.querySelectorAll('[data-info]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    document.querySelector('.tab[data-tab=info]').click();
    document.getElementById(a.dataset.info).scrollIntoView({ behavior: 'smooth' });
  }));

  // ---------- Status ----------
  function status(text, art = 'info') {
    const s = $('#status');
    s.hidden = !text;
    s.className = `status ${art}`;
    s.textContent = text || '';
  }

  // ---------- Ortssuche ----------
  const liste = $('#ort-treffer');
  function zeigeTreffer(treffer) {
    liste.innerHTML = '';
    for (const t of treffer) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<strong></strong> <span class="klein"></span>`;
      b.querySelector('strong').textContent = t.name;
      b.querySelector('span').textContent = t.zusatz;
      b.addEventListener('click', () => { waehle(t); liste.hidden = true; los(); });
      li.appendChild(b);
      liste.appendChild(li);
    }
    liste.hidden = treffer.length === 0;
  }
  // Liegt der Ort in den Rechengebieten von AROME und ICON-D2? Nur einmal je Ort prüfen, Ergebnis bleibt am Ort gespeichert.
  const imRechteck = (g, lat, lon) => lat >= g.latMin && lat <= g.latMax && lon >= g.lonMin && lon <= g.lonMax;
  function waehle(t) {
    if (!t.gebiet) t.gebiet = { arome: imRechteck(HZ.config.gebiete.arome, t.lat, t.lon), icon: imRechteck(HZ.config.gebiete.iconD2, t.lat, t.lon) };
    gewaehlt = t;
    $('#ort').value = t.name;
    try { localStorage.setItem('hz:ort', JSON.stringify(t)); } catch (e) { /* egal */ }
  }
  // Modus Echtzeit / Testmodus: Datum nur im Testmodus (Vorschlag: 15. Juli des Vorjahres)
  const testModus = () => document.querySelector('input[name=modus]:checked').value === 'test';
  document.querySelectorAll('input[name=modus]').forEach((x) => x.addEventListener('change', () => {
    $('#feld-testdatum').hidden = !testModus();
    if (testModus() && !$('#testdatum').value) $('#testdatum').value = `${new Date().getFullYear() - 1}-07-15`;
    if (gewaehlt) los();
  }));
  $('#testdatum').max = new Date(Date.now() - 6 * 86400e3).toISOString().slice(0, 10);
  $('#testdatum').addEventListener('change', () => gewaehlt && testModus() && los());
  $('#ort').addEventListener('input', () => { gewaehlt = null; liste.hidden = true; });

  $('#btn-gps').addEventListener('click', () => {
    if (!navigator.geolocation) return status('Dein Browser kann den Standort nicht bestimmen.', 'fehler');
    status('Standort wird bestimmt …');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        waehle({ name: 'Mein Standort', zusatz: `${p.coords.latitude.toFixed(3)}, ${p.coords.longitude.toFixed(3)}`, lat: p.coords.latitude, lon: p.coords.longitude });
        los();
      },
      () => status('Standort konnte nicht bestimmt werden. Bitte Ort oder PLZ eingeben.', 'fehler'),
      { timeout: 10000 },
    );
  });

  // ---------- Eingaben ----------
  const heutage = () => $('#einheit').value === 'heutage';
  const anzahl = () => Math.max(1, parseInt($('#dauer').value, 10) || 1);
  // Dropdowns Mähen ab / Einfahren bis: stündlich 06:00 bis 22:00
  const [uVon, uBis] = HZ.config.heutageUhrzeiten;
  for (const [id, std] of [['#maeh-von', HZ.config.maehenStandard], ['#einfahren-bis', HZ.config.einfahrenStandard]]) {
    for (let h = uVon; h <= uBis; h++) $(id).add(new Option(`${String(h).padStart(2, '0')}:00`, h, false, h === std));
  }
  const maehStunde = () => parseInt($('#maeh-von').value, 10);
  const einfahrStunde = () => parseInt($('#einfahren-bis').value, 10);
  const startStunde = () => parseInt(document.querySelector('input[name=start]:checked').value, 10);
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  // Erklärung unter der Auswahl: was „n Heutage“ genau heißt
  function erklaere() {
    const e = $('#dauer-erklaerung');
    $('#feld-maehen').hidden = !heutage();
    $('#feld-start').hidden = heutage();
    if (!heutage()) { e.textContent = ''; return; }
    const n = anzahl(), m = maehStunde(), ende = einfahrStunde();
    const std = (n - 1) * 24 + ende - m;
    if (std <= 0) { e.innerHTML = '<strong>Bei 1 Heutag muss das Einfahren nach dem Mähen liegen.</strong>'; return; }
    e.innerHTML = `${n} ${n === 1 ? 'Heutag' : 'Heutage'} = Mähen Tag 1 um ${hh(m)} bis Einfahren fertig `
      + `${n === 1 ? 'am selben Tag' : `Tag ${n}`} um ${hh(ende)} → <strong>${std} Stunden trocken</strong>${n > 1 ? ', Nächte inklusive' : ''}.`;
  }
  $('#einheit').addEventListener('change', () => {
    $('#dauer').max = heutage() ? HZ.config.prognoseTage - 1 : 96;
    if (+$('#dauer').value > +$('#dauer').max) $('#dauer').value = $('#dauer').max;
    erklaere();
  });
  $('#dauer').addEventListener('input', erklaere);
  ['#maeh-von', '#einfahren-bis'].forEach((s) => $(s).addEventListener('change', () => { erklaere(); if (letzteDaten) auswerten(); }));
  $('#dauer').max = HZ.config.prognoseTage - 1;
  erklaere();

  // ---------- Ablauf ----------
  $('#form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (gewaehlt) return los();
    status('Ort wird gesucht …');
    try {
      const treffer = await HZ.api.sucheOrt($('#ort').value);
      if (treffer.length === 0) return status('Kein Ort gefunden. Versuche es mit einem anderen Namen oder einer PLZ.', 'fehler');
      if (treffer.length === 1) { waehle(treffer[0]); return los(); }
      status('Bitte wähle den passenden Ort:');
      zeigeTreffer(treffer);
    } catch (e) {
      status(`Ortssuche fehlgeschlagen: ${e.message}`, 'fehler');
    }
  });

  // bei geänderten Optionen neu auswerten
  let letzteDaten = null;
  ['#dauer', '#einheit'].forEach((s) => $(s).addEventListener('change', () => letzteDaten && auswerten()));
  document.querySelectorAll('input[name=start]').forEach((x) => x.addEventListener('change', () => letzteDaten && auswerten()));

  async function los() {
    if (!gewaehlt) return;
    const g = gewaehlt.gebiet;
    // Hinweis sofort aus den gespeicherten Gebietsgrenzen, noch vor dem Laden (nicht im Testmodus)
    $('#ort-hinweis').hidden = testModus() || g.arome || g.icon;
    status('Wetterdaten werden geladen …');
    try {
      const testDatum = testModus() ? $('#testdatum').value || null : null;
      letzteDaten = await HZ.api.holePrognose(gewaehlt.lat, gewaehlt.lon, testDatum, { arome: g.arome });
      // Rückfall: liefern trotz Gebiet weder AROME noch ICON-D2 Werte, Hinweis ebenfalls zeigen (nur Echtzeit)
      const hatWerte = (m) => !!(m && m.t && m.t.some((v) => v != null));
      if (!testDatum && !hatWerte(letzteDaten.arome) && !hatWerte(letzteDaten.icon)) $('#ort-hinweis').hidden = false;
      if (testDatum) {
        status(`Testmodus: archivierte Vorhersage ab ${new Date(testDatum).toLocaleDateString('de-AT')}. ${letzteDaten.fehler.join(' · ')}`, 'test');
      } else {
        status(letzteDaten.fehler.length ? letzteDaten.fehler.join(' · ') : '', letzteDaten.fehler.length ? 'warnung' : 'info');
      }
      auswerten();
    } catch (e) {
      status(`Wetterdaten konnten nicht geladen werden: ${e.message}`, 'fehler');
    }
  }

  function auswerten() {
    const d = letzteDaten;
    const r = HZ.heu.aufbereiten(d);
    const ht = heutage(), n = anzahl();
    const stunden = ht ? (n - 1) * 24 + einfahrStunde() - maehStunde() : n;
    const start = ht ? maehStunde() : startStunde();
    const alleFenster = ht
      ? HZ.heu.sucheHeutage(d.zeiten, r.trocken, n, start, einfahrStunde())
      : HZ.heu.sucheFenster(d.zeiten, r.trocken, stunden, start);
    // Temperatur: an jedem Tag des Fensters mindestens heufensterTmaxMin °C, sonst nur „trocken, aber zu kühl“ (gelb)
    const tGrenze = HZ.config.heufensterTmaxMin;
    const { warm: fenster, kalt } = HZ.heu.nachTemperatur(alleFenster, d.zeiten, r.t, tGrenze);
    // Heutage: Schraffur über die ganze Trockenphase; Stunden: wie gewählt
    const phasen = (w) => HZ.heu.vereinige(ht ? HZ.heu.trockenphasen(w, r.trocken) : w);
    const bereiche = phasen(fenster);
    const gelb = phasen(kalt).filter((g) => !bereiche.some((b) => g.i0 < b.i1 && b.i0 < g.i1));

    $('#ergebnis').hidden = false;
    $('#ort-titel').textContent = `${gewaehlt.name}${gewaehlt.zusatz ? ' · ' + gewaehlt.zusatz : ''}`;

    const dauerText = ht ? `${n} ${n === 1 ? 'Heutag' : 'Heutagen'}` : `${stunden} Stunden`;
    const startText = ht ? `(Mähen ${hh(start)}, Einfahren bis ${hh(einfahrStunde())})`
      : { '-1': 'mit beliebigem Beginn', 0: 'ab 00:00', 9: 'ab Vormittag (09:00)', 12: 'ab Mittag (12:00)', 18: 'ab Abend (18:00)' }[start];
    const f = $('#fenster');
    f.innerHTML = '';
    const p = document.createElement('p');
    if (fenster.length) {
      // bei "beliebig" überlappende Fenster zu Trockenphasen zusammenfassen
      const liste = start < 0
        ? bereiche.map((b) => ({ von: d.zeiten[b.i0], bis: d.zeiten[b.i0] + (b.i1 - b.i0) * STUNDE, i0: b.i0, i1: b.i1 }))
        : fenster;
      const wort = start < 0 ? ['Trockenphase', 'Trockenphasen'] : ['mögliches Heuernte-Fenster', 'mögliche Heuernte-Fenster'];
      p.innerHTML = ht
        ? `<span class="ampel gruen"></span> <strong>${liste.length} ${wort[liste.length === 1 ? 0 : 1]}</strong> mit ${dauerText} ${startText}:`
        : `<span class="ampel gruen"></span> <strong>${liste.length} ${wort[liste.length === 1 ? 0 : 1]}</strong> mit mindestens ${dauerText} Trockenheit ${startText}:`;
      f.appendChild(p);
      const ul = document.createElement('ul');
      ul.className = 'fensterliste';
      for (const w of liste) {
        const li = document.createElement('li');
        const modelle = new Set(r.quelle.slice(w.i0, w.i1));
        li.textContent = (ht ? `Mähen ${zeitLabel(w.von)} → einfahren bis ${zeitLabel(w.bis)}` : `${zeitLabel(w.von)} bis ${zeitLabel(w.bis)}`)
          + (start < 0 ? ` (${w.i1 - w.i0} Stunden)` : '')
          + (modelle.has('arome') && modelle.size === 1 ? '' : ' (teils nur ECMWF, unsicherer)');
        ul.appendChild(li);
      }
      f.appendChild(ul);
    } else if (kalt.length) {
      p.innerHTML = '<span class="ampel gelb"></span> Es gibt zwar trockene Phasen, aber aufgrund des Temperaturniveaus aktuell kein geeignetes Heufenster.';
      f.appendChild(p);
    } else {
      const reicht = d.zeiten.length - Math.max(0, d.zeiten.findIndex((t) => start < 0 || teile(t).stunde === start)) >= stunden;
      p.innerHTML = `<span class="ampel rot"></span> <strong>Kein passendes Fenster</strong> mit ${ht ? dauerText : `${dauerText} Trockenheit`} ${startText} in ${d.testDatum ? 'den' : 'den nächsten'} ${HZ.config.prognoseTage} Tagen.`
        + (reicht ? '' : ' Die gewünschte Dauer ist länger als der Prognosezeitraum.');
      f.appendChild(p);
    }

    HZ.meteogramm.zeichne($('#meteogramm'), d, r, bereiche, $('#tooltip'), gelb);
    try { HZ.trocknung.aktualisiere(d, r); } catch (e) { console.error(e); }
    if (gewaehlt) HZ.ausblick.aktualisiere(d, gewaehlt);
    if (gewaehlt) wettertext(gewaehlt);

    const ref = (s) => (s ? zeitLabel(Date.parse(s)) : '–');
    if (d.testDatum) $('#modellstand').textContent = 'Testmodus: Daten aus der Historical-Forecast-API von Open-Meteo';
    else {
      // AROME und C-LAEF liefern den Lauf direkt mit (GeoSphere); für ICON-D2 und ECMWF steht er in den Metadaten von Open-Meteo
      const zeige = (icon, ecmwf) => {
        $('#modellstand').textContent = `Modelllauf AROME: ${ref(d.arome && d.arome.referenz)} · C-LAEF: ${ref(d.claef && d.claef.referenz)}`
          + ` · ICON-D2: ${icon} · ECMWF: ${ecmwf} · `
          + `abgerufen ${new Date(d.geholt).toLocaleString('de-AT', { timeZone: HZ.config.zeitzone, dateStyle: 'short', timeStyle: 'short' })}`;
      };
      zeige('…', '…');
      const lauf = (m) => fetch(`https://api.open-meteo.com/data/${m}/static/meta.json`).then((x) => x.json())
        .then((j) => (j.last_run_initialisation_time ? zeitLabel(j.last_run_initialisation_time * 1000) : '–')).catch(() => '–');
      Promise.all([lauf('dwd_icon_d2'), lauf('ecmwf_ifs')]).then(([i, e]) => zeige(i, e));
    }
  }

  // ---------- Verweis auf den GeoSphere-Wetterbericht fürs Bundesland ----------
  async function wettertext(ort) {
    const box = $('#wettertext');
    let land = ort.bundesland;
    if (!land) { try { land = await HZ.api.bundesland(ort.lat, ort.lon); ort.bundesland = land; } catch (e) { land = null; } }
    $('#wettertext-land').textContent = land ? `für ${land}` : 'für Österreich';
    const nr = land ? HZ.config.geosphereBundesland[land] : null;
    $('#wettertext-link').href = nr ? `https://www.geosphere.at/de#cut=${nr}` : 'https://www.geosphere.at/de';
    $('#wettertext-link').textContent = nr ? `Prognose für ${land} bei GeoSphere Austria öffnen`
      : land ? `Prognose bei GeoSphere Austria öffnen (dort ${land} wählen)` : 'Prognose für Österreich bei GeoSphere Austria öffnen';
    box.hidden = false;
  }

  // ---------- letzter Ort ----------
  try {
    const t = JSON.parse(localStorage.getItem('hz:ort') || 'null');
    if (t) { waehle(t); los(); }
  } catch (e) { /* egal */ }
})();
