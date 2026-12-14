// Karten: aktuelle Wetterkarten (Satellit, Radar) und Prognosekarten (Niederschlag)
HZ.karten = (() => {
  const { STUNDE, zeitLabel } = HZ.zeit;
  const AT = { s: 46.3, n: 49.1, w: 9.4, e: 17.2 }; // Österreich-Ausschnitt
  const GRENZEN = [[AT.s, AT.w], [AT.n, AT.e]];
  const ZENTRUM = [47.6, 13.3];

  const fmtZeit = (ms) => new Date(ms).toLocaleString('de-AT', {
    timeZone: HZ.config.zeitzone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });

  // gut sichtbares Schild mit Tag und Uhrzeit rechts oben in der Karte
  function zeitSchild(k) {
    const c = L.control({ position: 'topright' });
    c.onAdd = () => L.DomUtil.create('div', 'quellschild zeitschild');
    c.addTo(k);
    return (text) => { c.getContainer().textContent = text; };
  }

  function neueKarte(id, mitOsm = true) {
    // Ausschnitt auf Österreich begrenzt: nicht weiter heraus zoomen oder verschieben als bis zum Österreich-Ausschnitt
    const k = L.map(id, { zoomSnap: 0.25, maxZoom: 10, maxBounds: GRENZEN, maxBoundsViscosity: 1 });
    k.fitBounds(GRENZEN);
    const passe = () => k.setMinZoom(k.getBoundsZoom(GRENZEN, true));
    passe();
    k.on('resize', passe);
    if (mitOsm) {
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap-Mitwirkende', opacity: 0.6,
      }).addTo(k);
    }
    return k;
  }

  // Ortsmarker; wird beim Öffnen eines Reiters auf den aktuell gewählten Ort gesetzt
  const markerKarten = [];
  function ortMarker(k) {
    markerKarten.push(k);
    setzeMarker(k);
  }
  function setzeMarker(k) {
    if (k._hzMarker) { k.removeLayer(k._hzMarker); k._hzMarker = null; }
    const ort = HZ.app && HZ.app.ort();
    if (ort) k._hzMarker = L.circleMarker([ort.lat, ort.lon], { radius: 5, color: '#d6336c', weight: 2, fillOpacity: 0.9 }).addTo(k).bindTooltip(ort.name);
  }

  // ---------- Zeitleiste mit Abspielknopf ----------
  // auto: Animation läuft sofort (ab dem ersten Bild), am letzten Bild kurze Pause
  // bereich [lo, hi]: nur diese Bilder sind wählbar (z. B. Zeitraum, den ein Modell abdeckt); die Leiste zeigt trotzdem alles
  function zeitleiste(el, anzahl, label, beiWechsel, start = anzahl - 1, auto = false, bereich = [0, anzahl - 1]) {
    const [lo, hi] = bereich;
    const klemme = (i) => Math.max(lo, Math.min(hi, i));
    el.innerHTML = `<button type="button" class="play" title="Abspielen">▶</button>
      <input type="range" min="0" max="${anzahl - 1}" value="${start}">
      <span class="zeitlabel"></span>`;
    const r = el.querySelector('input'), b = el.querySelector('button'), lab = el.querySelector('.zeitlabel');
    let timer = null;
    const setze = (i) => { i = klemme(i); r.value = i; lab.textContent = label(i); beiWechsel(i); };
    const schritt = () => {
      const i = +r.value >= hi ? lo : +r.value + 1;
      setze(i);
      timer = setTimeout(schritt, i === hi ? 1800 : 600);
    };
    const stop = () => { clearTimeout(timer); timer = null; b.textContent = '▶'; };
    const los = () => { b.textContent = '❚❚'; timer = setTimeout(schritt, 600); };
    r.addEventListener('input', () => { stop(); setze(+r.value); });
    b.addEventListener('click', () => (timer ? stop() : los()));
    if (auto && hi > lo) { setze(lo); los(); } else setze(start);
    return { setze, index: () => +r.value, stop };
  }

  // ---------- Sonnenhöhe (für Tag/Nacht beim Satellitenbild) ----------
  function sonnenhoehe(ms, lat, lon) {
    const d = new Date(ms);
    const tag = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
    const g = (2 * Math.PI / 365) * (tag - 1 + (d.getUTCHours() - 12) / 24);
    const dekl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
    const zgl = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const min = d.getUTCHours() * 60 + d.getUTCMinutes() + zgl + 4 * lon;
    const stw = ((min / 4) - 180) * Math.PI / 180;
    const phi = lat * Math.PI / 180;
    return Math.asin(Math.sin(phi) * Math.sin(dekl) + Math.cos(phi) * Math.cos(dekl) * Math.cos(stw)) * 180 / Math.PI;
  }

  // ---------- Satellit (EUMETSAT, MTG FCI) ----------
  function satellit() {
    const k = neueKarte('karte-sat', false);
    const wms = 'https://view.eumetsat.int/geoserver/wms';
    const merc = (lat, lon) => L.CRS.EPSG3857.project(L.latLng(lat, lon));
    const sw = merc(45.6, 8.2), ne = merc(49.8, 18.4);
    const bounds = [[45.6, 8.2], [49.8, 18.4]];
    const B = 1100, H = Math.round(B * (ne.y - sw.y) / (ne.x - sw.x));
    const jetzt = Math.floor((Date.now() - 25 * 60e3) / 600e3) * 600e3; // letzte verfügbare 10-min-Zeit (ca.)
    const zeiten = []; for (let t = jetzt - 5 * STUNDE; t <= jetzt; t += 600e3) zeiten.push(t);
    const url = (t) => {
      const tag = sonnenhoehe(t, 47.5, 13.5) > 5;
      const layer = tag ? 'mtg_fd:vis06_hrfi' : 'mtg_fd:ir105_hrfi';
      return { tag, src: `${wms}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857`
        + `&bbox=${sw.x},${sw.y},${ne.x},${ne.y}&width=${B}&height=${H}&format=image/jpeg&time=${new Date(t).toISOString().slice(0, 19)}Z` };
    };
    const bilder = zeiten.map((t) => { const u = url(t); const img = new Image(); img.src = u.src; return u; });
    const overlay = L.imageOverlay(bilder[bilder.length - 1].src, bounds).addTo(k);
    // eigene Ebene über dem Satellitenbild (Overlay-Pane liegt sonst über den Kacheln)
    k.createPane('grenzen').style.zIndex = 450;
    k.getPane('grenzen').style.pointerEvents = 'none';
    L.tileLayer.wms(wms, {
      pane: 'grenzen',
      layers: 'osmgray:ne_10m_admin_0_boundary_lines_land,osmgray:ne_10m_admin_1_states_provinces_lines',
      format: 'image/png', transparent: true, className: 'grenzen', attribution: 'Satellit: © EUMETSAT (MTG FCI)',
    }).addTo(k);
    ortMarker(k);
    const schild = zeitSchild(k);
    zeitleiste(document.getElementById('zeit-sat'), zeiten.length,
      (i) => `${fmtZeit(zeiten[i])} · ${bilder[i].tag ? 'sichtbar (VIS)' : 'Infrarot (IR)'}`,
      (i) => { overlay.setUrl(bilder[i].src); schild(fmtZeit(zeiten[i])); }, zeiten.length - 1, true);
    return k;
  }

  // ---------- Radar (RainViewer) ----------
  function radar() {
    const k = neueKarte('karte-radar');
    ortMarker(k);
    radarLaden(k).catch((e) => {
      console.error(e);
      const s = document.getElementById('wetterkarten-status');
      s.hidden = false; s.textContent = `Radarbild konnte nicht geladen werden: ${e.message}`;
    });
    return k;
  }

  async function radarLaden(k) {
    const d = await fetch('https://api.rainviewer.com/public/weather-maps.json').then((r) => r.json());
    const frames = d.radar.past;
    const ebenen = frames.map((f) => L.tileLayer(`${d.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, {
      opacity: 0, maxNativeZoom: 7, maxZoom: 10, attribution: 'Radar: <a href="https://www.rainviewer.com" target="_blank" rel="noopener">RainViewer</a>',
    }).addTo(k));
    let aktiv = null;
    const schild = zeitSchild(k);
    zeitleiste(document.getElementById('zeit-radar'), frames.length, (i) => fmtZeit(frames[i].time * 1000), (i) => {
      schild(fmtZeit(frames[i].time * 1000));
      if (aktiv) aktiv.setOpacity(0);
      aktiv = ebenen[i]; aktiv.setOpacity(0.8);
    }, frames.length - 1, true);
    return k;
  }

  // ---------- Prognosekarten: Niederschlag aus AROME (GeoSphere) und ECMWF (Open-Meteo) ----------
  const GITTER_AROME = { lat0: 46.3, dlat: 0.12, nlat: 24, lon0: 9.4, dlon: 0.18, nlon: 44 };
  const GITTER_ECMWF = { lat0: 46.25, dlat: 0.25, nlat: 13, lon0: 9.25, dlon: 0.25, nlon: 33 };
  // ICON-D2 etwas gröber als AROME, damit die Abfrage bei Open-Meteo klein bleibt (wird erst bei Auswahl geladen)
  const GITTER_ICON = { lat0: 46.3, dlat: 0.15, nlat: 19, lon0: 9.4, dlon: 0.22, nlon: 36 };
  const punkte = (g) => {
    const p = [];
    for (let i = 0; i < g.nlat; i++) for (let j = 0; j < g.nlon; j++) p.push([+(g.lat0 + i * g.dlat).toFixed(3), +(g.lon0 + j * g.dlon).toFixed(3)]);
    return p;
  };

  // GeoSphere ist zeitweise überlastet (HTTP 502/503/504 oder sehr langsam): bis zu 3 Versuche mit Pause, 60 s Zeitlimit je Versuch
  async function holeMitWiederholung(u) {
    let fehler = null;
    for (let versuch = 0; versuch < 3; versuch++) {
      if (versuch) await new Promise((r) => setTimeout(r, 3000 * versuch));
      const ab = new AbortController(); const uhr = setTimeout(() => ab.abort(), 60000);
      try {
        const r = await fetch(u, { signal: ab.signal });
        if (r.ok) return await r.json();
        fehler = new Error(`GeoSphere HTTP ${r.status}`);
        if (r.status < 500 && r.status !== 429) throw fehler;
      } catch (e) {
        fehler = e.name === 'AbortError' ? new Error('GeoSphere antwortet nicht (Zeitlimit)') : e;
        if (/HTTP 4\d\d/.test(fehler.message) && !/429/.test(fehler.message)) throw fehler;
      } finally { clearTimeout(uhr); }
    }
    throw fehler;
  }

  // Punktgitter über GeoSphere-Zeitreihen holen (je 220 Punkte, höchstens drei Abfragen gleichzeitig wegen Limit 5/s)
  async function holeGeosphere(dataset, param, fortschritt) {
    const p = punkte(GITTER_AROME);
    const teile = []; for (let i = 0; i < p.length; i += 220) teile.push(p.slice(i, i + 220));
    let zeiten = null; const werte = new Array(p.length);
    let fertig = 0;
    const arbeite = async (k) => {
      const u = `${HZ.config.api.geosphere}/${dataset}?parameters=${param}&output_format=geojson&`
        + teile[k].map((q) => `lat_lon=${q[0]},${q[1]}`).join('&');
      const d = await holeMitWiederholung(u);
      zeiten = d.timestamps.map((x) => Date.parse(x));
      d.features.forEach((f, n) => { werte[k * 220 + n] = HZ.api.stundenwerte(f.properties.parameters[param].data); });
      if (fortschritt) fortschritt(++fertig, teile.length);
    };
    for (let k = 0; k < teile.length; k += 3) await Promise.all([0, 1, 2].filter((n) => k + n < teile.length).map((n) => arbeite(k + n)));
    return { gitter: GITTER_AROME, zeiten, werte };
  }
  const holeArome = (f) => holeGeosphere(HZ.config.api.aromeDataset, 'tp', f);
  // Parametername für Niederschlag im Nowcast: 'rr' (15-min-Summe); Ausweichnamen falls die API ihn ablehnt
  async function holeNowcast() {
    let fehler = null;
    for (const p of ['rr', 'rain', 'tp']) {
      try { return await holeGeosphere(HZ.config.api.nowcastDataset, p); } catch (e) { fehler = e; if (!/HTTP 4\d\d/.test(e.message)) break; }
    }
    throw fehler;
  }

  async function holeEcmwf() {
    const p = punkte(GITTER_ECMWF);
    const u = `${HZ.config.api.openMeteo}?latitude=${p.map((q) => q[0]).join(',')}&longitude=${p.map((q) => q[1]).join(',')}`
      + `&hourly=precipitation&models=ecmwf_ifs&forecast_days=${HZ.config.prognoseTage + 1}&timezone=GMT&timeformat=unixtime`;
    const d = await fetch(u).then((r) => r.json());
    if (d.error) throw new Error(d.reason);
    const liste = Array.isArray(d) ? d : [d];
    return { gitter: GITTER_ECMWF, zeiten: liste[0].hourly.time.map((s) => s * 1000), werte: liste.map((x) => x.hourly.precipitation) };
  }

  async function holeIcon() {
    const p = punkte(GITTER_ICON);
    const teile = []; for (let i = 0; i < p.length; i += 350) teile.push(p.slice(i, i + 350));
    const antworten = await Promise.all(teile.map(async (t) => {
      const u = `${HZ.config.api.openMeteo}?latitude=${t.map((q) => q[0]).join(',')}&longitude=${t.map((q) => q[1]).join(',')}`
        + '&hourly=precipitation&models=icon_d2&forecast_days=3&timezone=GMT&timeformat=unixtime';
      const d = await fetch(u).then((r) => r.json());
      if (d.error) throw new Error(d.reason);
      return Array.isArray(d) ? d : [d];
    }));
    const liste = antworten.flat();
    return { gitter: GITTER_ICON, zeiten: liste[0].hourly.time.map((s) => s * 1000), werte: liste.map((x) => x.hourly.precipitation) };
  }
  // Zeit -> Index, nur Zeitpunkte, für die das Modell wirklich Werte hat
  function zeitIndex(q) {
    const m = new Map();
    if (q) q.zeiten.forEach((t, i) => { if (q.werte.some((w) => w && w[i] != null)) m.set(t, i); });
    return m;
  }

  // Wert an Position (lat, lon) bilinear aus einem Punktgitter
  function probe(q, ti, lat, lon) {
    const g = q.gitter;
    const y = (lat - g.lat0) / g.dlat, x = (lon - g.lon0) / g.dlon;
    const i = Math.max(0, Math.min(g.nlat - 2, Math.floor(y))), j = Math.max(0, Math.min(g.nlon - 2, Math.floor(x)));
    const fy = Math.max(0, Math.min(1, y - i)), fx = Math.max(0, Math.min(1, x - j));
    const v = (a, b) => { const r = q.werte[a * g.nlon + b]; const w = r && r[ti]; return w == null ? NaN : w; };
    return (v(i, j) * (1 - fx) + v(i, j + 1) * fx) * (1 - fy) + (v(i + 1, j) * (1 - fx) + v(i + 1, j + 1) * fx) * fy;
  }

  // Farbskala (mm)
  // Regen in denselben Farben und Stufen wie das Radarbild (RainViewer „Universal Blue“), auch für INCA und die Stundenkarte, damit alle Karten vergleichbar sind
  const STUFEN_RADAR = [[0.1, '#9be1f0'], [0.5, '#2ea8d8'], [2, '#1565a8'], [10, '#0b3473'], [20, '#ffe600'], [50, '#ff8c00'], [100, '#e81e1e']];
  const NAMEN_RADAR = ['schwach (< 0,5)', 'leicht (0,5–2)', 'mäßig (2–10)', 'stark (10–20)', 'sehr stark (20–50)', 'Starkregen (50–100)', 'Unwetter (> 100)'];
  const STUFEN_S = [[0.5, '#c5e4fb'], [2, '#8cc8f5'], [5, '#4aa3ec'], [10, '#1c7ed6'], [20, '#1b4fbf'], [40, '#7b2cbf'], [80, '#c2255c']];
  const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  function farbe(v, stufen) {
    let c = null;
    for (const [g, f] of stufen) if (v >= g) c = f;
    return c && hex(c);
  }
  function legende(el, stufen, einheit) {
    el.innerHTML = stufen.map(([g, f]) => `<span><i style="background:${f}"></i>≥ ${String(g).replace('.', ',')}</span>`).join('') + ` <span class="klein">${einheit}</span>`;
  }

  // Raster für die Darstellung (Mercator-Zeilen, damit es zur Karte passt)
  const RB = 260, RH = 150;
  function rasterKoordinaten() {
    const p = (lat, lon) => L.CRS.EPSG3857.project(L.latLng(lat, lon));
    const a = p(AT.s, AT.w), b = p(AT.n, AT.e);
    const lats = [], lons = [];
    for (let y = 0; y < RH; y++) lats.push(L.CRS.EPSG3857.unproject(L.point(a.x, b.y + (a.y - b.y) * (y + 0.5) / RH)).lat);
    for (let x = 0; x < RB; x++) lons.push(AT.w + (AT.e - AT.w) * (x + 0.5) / RB);
    return { lats, lons };
  }

  function zeichneRaster(canvas, feld, stufen) {
    canvas.width = RB; canvas.height = RH;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(RB, RH);
    for (let n = 0; n < RB * RH; n++) {
      const c = Number.isNaN(feld[n]) ? null : farbe(feld[n], stufen);
      if (!c) continue;
      img.data.set([c[0], c[1], c[2], 190], n * 4);
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  }

  // ---------- INCA-Niederschlagsanalyse (GeoSphere): letzte 6 Stunden, stündlich, Schnee eingefärbt ----------
  // Schnee in cm Neuschnee pro Stunde, Faustregel 1 mm Wasser ≈ 1 cm (nasser Schnee um 0 °C); ab 5 cm/h dunkellila
  const STUFEN_SCHNEE = [[0.1, '#f3d9fa'], [0.5, '#e599f7'], [1, '#cc5de8'], [2, '#ae3ec9'], [5, '#5f1f70']];
  const NAMEN_SCHNEE = ['< 0,5', '0,5–1', '1–2', '2–5', '≥ 5'];
  const SCHNEE_BIS = 1; // °C: darunter wird Niederschlag als Schnee gezeichnet (grobe Abschätzung über die Lufttemperatur)

  async function holeInca(fortschritt) {
    const p = punkte(GITTER_AROME);
    const teile = []; for (let i = 0; i < p.length; i += 220) teile.push(p.slice(i, i + 220));
    const ende = Math.floor(Date.now() / STUNDE) * STUNDE;
    const start = ende - 8 * STUNDE; // Analyse kommt mit ca. 1 h Verzug; leere Stunden werden unten verworfen
    const iso = (t) => new Date(t).toISOString().slice(0, 16);
    let zeiten = null; const rr = new Array(p.length), t2 = new Array(p.length);
    let fertig = 0;
    const arbeite = async (k) => {
      const u = `https://dataset.api.hub.geosphere.at/v1/timeseries/historical/inca-v1-1h-1km?parameters=RR,T2M`
        + `&start=${iso(start)}&end=${iso(ende)}&output_format=geojson&` + teile[k].map((q) => `lat_lon=${q[0]},${q[1]}`).join('&');
      const d = await holeMitWiederholung(u);
      zeiten = d.timestamps.map((x) => Date.parse(x));
      d.features.forEach((f, n) => { rr[k * 220 + n] = f.properties.parameters.RR.data; t2[k * 220 + n] = f.properties.parameters.T2M.data; });
      if (fortschritt) fortschritt(++fertig, teile.length);
    };
    for (let k = 0; k < teile.length; k += 3) await Promise.all([0, 1, 2].filter((n) => k + n < teile.length).map((n) => arbeite(k + n)));
    // nur Stunden mit Daten, davon die letzten 6
    const idx = zeiten.map((_, i) => i).filter((i) => rr.some((r) => r && r[i] != null)).slice(-6);
    return { idx, zeiten, rr: { gitter: GITTER_AROME, werte: rr }, t2: { gitter: GITTER_AROME, werte: t2 } };
  }

  function inca() {
    const k = neueKarte('karte-inca');
    ortMarker(k);
    const ov = L.imageOverlay('data:,', GRENZEN, { attribution: 'INCA: GeoSphere Austria (CC BY 4.0)' }).addTo(k);
    const leg = document.getElementById('legende-inca');
    const zeile = (name, stufen, namen, einheit) => `<div class="farblegende"><span class="klein">${name}:</span>`
      + stufen.map(([, f], i) => `<span><i style="background:${f}"></i>${namen[i]}</span>`).join('') + ` <span class="klein">${einheit}</span></div>`;
    leg.innerHTML = zeile('Regen', STUFEN_RADAR, NAMEN_RADAR, 'ca. mm pro Stunde')
      + zeile('Schnee', STUFEN_SCHNEE, NAMEN_SCHNEE, 'ca. cm Neuschnee pro Stunde (1 mm ≈ 1 cm)');
    const status = document.getElementById('inca-status');
    const schild = zeitSchild(k);
    status.hidden = false; status.textContent = 'INCA-Analyse wird geladen …';
    holeInca((a, n) => { status.textContent = `INCA-Analyse wird geladen … ${a} von ${n}`; }).then((d) => {
      if (!d.idx.length) throw new Error('keine Daten');
      const { lats, lons } = rasterKoordinaten();
      const c = document.createElement('canvas');
      const bilder = d.idx.map((ti) => {
        c.width = RB; c.height = RH;
        const ctx = c.getContext('2d'); const img = ctx.createImageData(RB, RH);
        for (let y = 0; y < RH; y++) for (let x = 0; x < RB; x++) {
          const v = probe(d.rr, ti, lats[y], lons[x]);
          if (!(v >= 0.1)) continue;
          const schnee = probe(d.t2, ti, lats[y], lons[x]) <= SCHNEE_BIS;
          const f = farbe(v, schnee ? STUFEN_SCHNEE : STUFEN_RADAR);
          if (f) img.data.set([f[0], f[1], f[2], 190], (y * RB + x) * 4);
        }
        ctx.putImageData(img, 0, 0);
        return c.toDataURL();
      });
      status.hidden = true;
      zeitleiste(document.getElementById('zeit-inca'), bilder.length,
        (i) => `Stunde bis ${fmtZeit(d.zeiten[d.idx[i]])}`, (i) => { ov.setUrl(bilder[i]); schild(`Stunde bis ${fmtZeit(d.zeiten[d.idx[i]])}`); }, bilder.length - 1, true);
    }).catch((e) => {
      console.error(e);
      status.hidden = false; status.textContent = `INCA-Analyse derzeit nicht verfügbar (${e.message}).`;
    });
    return k;
  }

  // Kennzeichnung Nowcast / Wettermodell
  const QUELLEN = {
    INCA: { text: 'Nowcast INCA', art: 'nowcast' },
    AROME: { text: 'Wettermodell AROME', art: 'modell' },
    ECMWF: { text: 'Wettermodell ECMWF', art: 'modell2' },
    ICON: { text: 'Wettermodell ICON-D2', art: 'modell3' },
    '–': { text: 'keine Daten', art: 'leer' },
  };
  function quellband(el, frames) {
    // farbige Abschnitte unter dem Regler: Nowcast, AROME, ECMWF
    const n = frames.length; const teile = [];
    frames.forEach((f, i) => { const l = teile[teile.length - 1]; if (l && l.q === f.quelle) l.bis = i + 1; else teile.push({ q: f.quelle, von: i, bis: i + 1 }); });
    el.innerHTML = teile.map((t) => `<span class="q-${QUELLEN[t.q].art}" style="left:${(t.von / n) * 100}%;width:${((t.bis - t.von) / n) * 100}%"
      title="${QUELLEN[t.q].text}">${QUELLEN[t.q].text}</span>`).join('');
    // Legende darunter, weil der Nowcast-Abschnitt sehr schmal ist
    let leg = el.nextElementSibling;
    if (!leg || !leg.classList.contains('quellleg')) { leg = document.createElement('div'); leg.className = 'quellleg'; el.after(leg); }
    leg.innerHTML = teile.map((t) => `<span><i class="q-${QUELLEN[t.q].art}"></i>${QUELLEN[t.q].text}${t.q === 'INCA' ? ` (bis ${HZ.zeit.zeitLabel(frames[t.bis - 1].t)})` : ''}</span>`).join('');
  }
  function quellSchild(k) {
    const c = L.control({ position: 'topright' });
    c.onAdd = () => { const d = L.DomUtil.create('div', 'quellschild'); return d; };
    c.addTo(k);
    return (q) => {
      const d = c.getContainer(); d.className = `quellschild q-${QUELLEN[q].art}`;
      d.textContent = QUELLEN[q].text;
    };
  }

  // Quellband genau unter den Regler der Zeitleiste legen
  function passeQuellband() {
    const band = document.getElementById('quellen-rr'), r = document.querySelector('#zeit-rr input');
    if (!band || !r || !r.offsetWidth) return;
    const a = band.parentNode.getBoundingClientRect(), b = r.getBoundingClientRect();
    band.style.marginLeft = `${b.left - a.left - parseFloat(getComputedStyle(band.parentNode).paddingLeft)}px`;
    band.style.width = `${b.width}px`;
  }
  window.addEventListener('resize', passeQuellband);

  function prognose() {
    const status = document.getElementById('prognosekarten-status');
    status.hidden = false;
    status.textContent = 'Niederschlagsdaten werden geladen …';

    // Karten sofort anlegen, Daten kommen nach (zuerst ECMWF, dann INCA-Nowcast und AROME)
    const k1 = neueKarte('karte-rr');
    ortMarker(k1);
    const ov1 = L.imageOverlay('data:,', GRENZEN, { attribution: 'INCA, AROME: GeoSphere Austria · ICON-D2, ECMWF: Open-Meteo' }).addTo(k1);
    const schild1 = quellSchild(k1); // oben das Modell,
    const zeit1 = zeitSchild(k1);    // darunter als eigenes Schild Tag und Uhrzeit
    const c1 = document.createElement('canvas');
    document.getElementById('legende-rr').innerHTML = STUFEN_RADAR.map(([, f], i) => `<span><i style="background:${f}"></i>${NAMEN_RADAR[i]}</span>`).join('') + ' <span class="klein">mm pro Stunde</span>';
    const k2 = neueKarte('karte-summe');
    ortMarker(k2);
    const ov2 = L.imageOverlay('data:,', GRENZEN).addTo(k2);
    const schild2 = zeitSchild(k2);
    const c2 = document.createElement('canvas');
    legende(document.getElementById('legende-summe'), STUFEN_S, 'mm im Zeitraum');

    const { lats, lons } = rasterKoordinaten();
    const von = document.getElementById('summe-von'), bis = document.getElementById('summe-bis');
    const band = document.getElementById('summe-band'), lab = document.getElementById('summe-label');
    const marken = document.getElementById('summe-marken');

    let frames = [], felder = [], zl = null, bereich = [0, 0];
    // Summenregler nur im Bereich mit Daten
    const klemmeSumme = () => {
      for (const r of [von, bis]) r.value = Math.max(bereich[0], Math.min(bereich[1] + 1, +r.value));
    };
    const summe = () => {
      if (!felder.length) return;
      let a = +von.value, b = +bis.value;
      if (a > b) [a, b] = [b, a];
      if (a === b) b = Math.min(frames.length, a + 1);
      band.style.left = `${(a / frames.length) * 100}%`;
      band.style.width = `${((b - a) / frames.length) * 100}%`;
      const f = new Float32Array(RB * RH);
      for (let h = a; h < b; h++) { const g = felder[h]; for (let n = 0; n < f.length; n++) f[n] += Number.isNaN(g[n]) ? 0 : g[n]; }
      const std = (frames[b - 1].t - frames[a].t) / STUNDE + frames[a].h;
      lab.textContent = `${fmtZeit(frames[a].t - frames[a].h * STUNDE)} bis ${fmtZeit(frames[b - 1].t)} (${String(+std.toFixed(2)).replace('.', ',')} Stunden)`;
      schild2(`${fmtZeit(frames[a].t - frames[a].h * STUNDE)} bis ${fmtZeit(frames[b - 1].t)}`);
      ov2.setUrl(zeichneRaster(c2, f, STUFEN_S));
    };
    let geplant = false, selbstGewaehlt = false;
    const planeSumme = () => { klemmeSumme(); selbstGewaehlt = true; if (geplant) return; geplant = true; requestAnimationFrame(() => { geplant = false; summe(); }); };
    von.oninput = planeSumme; bis.oninput = planeSumme;
    // Klick oder Tippen auf die Leiste: nächstgelegenen Griff dorthin setzen
    document.querySelector('.doppelregler').addEventListener('pointerdown', (e) => {
      if (e.target === von || e.target === bis || !frames.length) return;
      const r = e.currentTarget.getBoundingClientRect();
      const w = Math.round(((e.clientX - r.left) / r.width) * frames.length);
      const griff = Math.abs(w - +von.value) <= Math.abs(w - +bis.value) ? von : bis;
      griff.value = Math.max(0, Math.min(frames.length, w));
      planeSumme();
    });

    // Modellwahl: 'kombi' = INCA-Nowcast, dann AROME, dann ECMWF; sonst nur das gewählte Modell
    const daten = { INCA: null, AROME: null, ECMWF: null, ICON: null };
    let modus = 'kombi';
    // Bildfolge: INCA-Nowcast (15 min) bis zur letzten vollen Stunde, danach stündlich AROME, dann ECMWF
    const aufbauen = () => {
      const { INCA: N } = daten;
      const altZeit = zl && zl.index() > 0 ? zl.zeit : null;
      const alteFrames = frames;
      const jetzt = Date.now();
      const ende = Math.floor(jetzt / STUNDE) * STUNDE + (HZ.config.prognoseTage * 24 + 1) * STUNDE;
      frames = [];
      let ncEnde = Math.floor(jetzt / STUNDE) * STUNDE;
      if (N && (modus === 'kombi' || modus === 'INCA')) {
        const letzteVolle = Math.floor(Math.max(...N.zeiten) / STUNDE) * STUNDE;
        N.zeiten.forEach((t, i) => { if (t > jetzt && t <= letzteVolle) frames.push({ t, h: 0.25, quelle: 'INCA', q: N, ti: i }); });
        if (frames.length) ncEnde = letzteVolle;
      }
      const reihen = modus === 'kombi' ? ['AROME', 'ECMWF'] : modus === 'INCA' ? [] : [modus];
      const idx = Object.fromEntries(reihen.map((m) => [m, zeitIndex(daten[m])]));
      for (let t = ncEnde + STUNDE; t < ende; t += STUNDE) {
        const m = reihen.find((x) => idx[x].has(t));
        frames.push(m ? { t, h: 1, quelle: m, q: daten[m], ti: idx[m].get(t) } : { t, h: 1, quelle: '–', q: null });
      }
      // wählbarer Bereich: erstes bis letztes Bild mit Daten
      const mitDaten = frames.map((fr, i) => (fr.q ? i : -1)).filter((i) => i >= 0);
      bereich = mitDaten.length ? [mitDaten[0], mitDaten[mitDaten.length - 1]] : [0, frames.length - 1];
      felder = frames.map((fr) => {
        const f = new Float32Array(RB * RH).fill(NaN);
        if (fr.q) for (let y = 0; y < RH; y++) for (let x = 0; x < RB; x++) f[y * RB + x] = probe(fr.q, fr.ti, lats[y], lons[x]);
        return f;
      });
      // Stundenkarte zeigt mm/h, auch für 15-min-Schritte
      const rate = (i) => { const g = felder[i], h = frames[i].h; return h === 1 ? g : g.map((v) => v / h); };
      const altT = altZeit ? frames.findIndex((fr) => fr.t >= altZeit) : bereich[0];
      if (zl) zl.stop();
      const z = zeitleiste(document.getElementById('zeit-rr'), frames.length,
        (n) => `${fmtZeit(frames[n].t)} · ${QUELLEN[frames[n].quelle].text}`,
        (n) => { ov1.setUrl(zeichneRaster(c1, rate(n), STUFEN_RADAR)); zeit1(fmtZeit(frames[n].t)); schild1(frames[n].quelle); }, Math.max(0, altT), false, bereich);
      zl = { ...z, get zeit() { return frames[z.index()].t; } };
      quellband(document.getElementById('quellen-rr'), frames);
      passeQuellband();
      quellband(document.getElementById('quellen-summe'), frames);

      // gewählten Zeitraum behalten, wenn später weitere Daten nachkommen
      const altVon = selbstGewaehlt && alteFrames.length ? alteFrames[Math.min(+von.value, alteFrames.length - 1)].t : null;
      const altBis = selbstGewaehlt && alteFrames.length ? alteFrames[Math.max(0, Math.min(+bis.value, alteFrames.length) - 1)].t : null;
      von.max = bis.max = frames.length;
      const tag = frames.findIndex((fr) => fr.t >= frames[bereich[0]].t + 23.9 * STUNDE);
      von.value = bereich[0]; bis.value = Math.min(tag > 0 ? tag + 1 : frames.length, bereich[1] + 1);
      if (altVon != null) {
        const a = frames.findIndex((fr) => fr.t >= altVon), b = frames.findIndex((fr) => fr.t >= altBis);
        if (a >= 0) von.value = a;
        if (b >= 0) bis.value = b + 1;
      }
      klemmeSumme();
      marken.innerHTML = '';
      frames.forEach((fr, i) => {
        const p = HZ.zeit.teile(fr.t);
        if (p.stunde !== 0 || fr.h !== 1 || new Date(fr.t).getUTCMinutes() !== 0) return;
        const m = document.createElement('span');
        m.style.left = `${(i / frames.length) * 100}%`;
        m.textContent = HZ.zeit.tagLabel(fr.t);
        marken.appendChild(m);
      });
      summe();
    };

    // Lade-Zustand je Quelle: undefined = noch nicht angefragt, 'laedt', 'ok', 'fehler'
    const zustand = {};
    const NAME = { INCA: 'INCA-Nowcast', AROME: 'AROME', ECMWF: 'ECMWF', ICON: 'ICON-D2' };
    const zeigeStatus = () => {
      const noetig = modus === 'kombi' ? ['INCA', 'AROME', 'ECMWF'] : [modus];
      const laedt = noetig.filter((m) => zustand[m] === 'laedt'), fehlt = noetig.filter((m) => zustand[m] === 'fehler');
      status.hidden = false;
      if (laedt.length) status.textContent = `${laedt.map((m) => NAME[m]).join(', ')} wird geladen …${modus === 'kombi' && laedt.includes('AROME') && daten.ECMWF ? ' (bis dahin zeigen die Karten ECMWF)' : ''}`;
      else if (fehlt.length === noetig.length) status.textContent = `${fehlt.map((m) => NAME[m]).join(', ')} derzeit nicht verfügbar.`;
      else if (fehlt.length) status.textContent = `${fehlt.map((m) => NAME[m]).join(' und ')} derzeit nicht verfügbar, Karten zeigen die übrigen Daten.`;
      else status.hidden = true;
    };
    const lade = (m, f) => {
      if (zustand[m]) return;
      zustand[m] = 'laedt'; zeigeStatus();
      f().then((x) => { daten[m] = x; zustand[m] = 'ok'; }).catch((e) => { console.error(m, e); zustand[m] = 'fehler'; })
        .then(() => { if (modus === 'kombi' ? m !== 'ICON' : modus === m) aufbauen(); zeigeStatus(); });
    };
    const knoepfe = document.querySelectorAll('#modellwahl button');
    knoepfe.forEach((b) => b.addEventListener('click', () => {
      modus = b.dataset.modell;
      knoepfe.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      selbstGewaehlt = false;
      aufbauen(); zeigeStatus();
      if (modus === 'ICON') lade('ICON', holeIcon);
    }));
    lade('ECMWF', holeEcmwf);
    lade('INCA', holeNowcast);
    lade('AROME', () => holeArome((a, b) => { if (modus === 'kombi' || modus === 'AROME') status.textContent = `AROME wird geladen … ${a} von ${b}${modus === 'kombi' && daten.ECMWF ? ' (bis dahin zeigen die Karten ECMWF)' : ''}`; }));
    return [k1, k2];
  }

  // ---------- Tabs: Karten erst beim ersten Öffnen anlegen ----------
  const angelegt = {};
  function zeige(tab) {
    try {
      markerKarten.forEach(setzeMarker);
      if (tab === 'wetterkarten') {
        if (!angelegt.wetter) {
          angelegt.wetter = [satellit(), radar(), inca()];
          // Blitzortung.org-Live-Karte (Einbettung laut map.blitzortung.org/mapexample.html), Ausschnitt Österreich
          document.getElementById('blitzkarte').src = 'https://map.blitzortung.org/index.php?interactive=0&NavigationControl=0'
            + '&FullScreenControl=0&Cookies=0&InfoDiv=0&MenuButtonDiv=0&ScaleControl=1&LinksCheckboxChecked=0'
            + '&MapStyle=0#7/47.6/13.3';
        }
        angelegt.wetter.forEach((k) => k.invalidateSize());
        HZ.stationen.zeige();
      }
      if (tab === 'prognosekarten') {
        if (!angelegt.prog) angelegt.prog = prognose();
        angelegt.prog.forEach((k) => k.invalidateSize());
        passeQuellband();
      }
    } catch (e) {
      console.error(e);
      const s = document.getElementById(tab === 'wetterkarten' ? 'wetterkarten-status' : 'prognosekarten-status');
      s.hidden = false; s.textContent = `Karte konnte nicht geladen werden: ${e.message}`;
    }
  }

  return { zeige, sonnenhoehe };
})();
