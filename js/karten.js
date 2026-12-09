// Karten: aktuelle Wetterkarten (Satellit, Radar) und Prognosekarten (Niederschlag)
HZ.karten = (() => {
  const { STUNDE, zeitLabel } = HZ.zeit;
  const AT = { s: 46.3, n: 49.1, w: 9.4, e: 17.2 }; // Österreich-Ausschnitt
  const GRENZEN = [[AT.s, AT.w], [AT.n, AT.e]];
  const ZENTRUM = [47.6, 13.3];

  const fmtZeit = (ms) => new Date(ms).toLocaleString('de-AT', {
    timeZone: HZ.config.zeitzone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });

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

  function ortMarker(k) {
    const ort = HZ.app && HZ.app.ort();
    if (ort) L.circleMarker([ort.lat, ort.lon], { radius: 5, color: '#d6336c', weight: 2, fillOpacity: 0.9 }).addTo(k).bindTooltip(ort.name);
  }

  // ---------- Zeitleiste mit Abspielknopf ----------
  function zeitleiste(el, anzahl, label, beiWechsel, start = anzahl - 1) {
    el.innerHTML = `<button type="button" class="play" title="Abspielen">▶</button>
      <input type="range" min="0" max="${anzahl - 1}" value="${start}">
      <span class="zeitlabel"></span>`;
    const r = el.querySelector('input'), b = el.querySelector('button'), lab = el.querySelector('.zeitlabel');
    let timer = null;
    const setze = (i) => { r.value = i; lab.textContent = label(i); beiWechsel(i); };
    r.addEventListener('input', () => setze(+r.value));
    b.addEventListener('click', () => {
      if (timer) { clearInterval(timer); timer = null; b.textContent = '▶'; return; }
      b.textContent = '❚❚';
      timer = setInterval(() => setze((+r.value + 1) % anzahl), 600);
    });
    setze(start);
    return { setze, index: () => +r.value, stop: () => { clearInterval(timer); timer = null; } };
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
    L.tileLayer.wms(wms, {
      layers: 'osmgray:ne_10m_admin_0_boundary_lines_land,osmgray:ne_10m_admin_1_states_provinces_lines',
      format: 'image/png', transparent: true, className: 'grenzen', attribution: 'Satellit: © EUMETSAT (MTG FCI)',
    }).addTo(k);
    ortMarker(k);
    zeitleiste(document.getElementById('zeit-sat'), zeiten.length,
      (i) => `${fmtZeit(zeiten[i])} · ${bilder[i].tag ? 'sichtbar (VIS)' : 'Infrarot (IR)'}`,
      (i) => overlay.setUrl(bilder[i].src));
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
    zeitleiste(document.getElementById('zeit-radar'), frames.length, (i) => fmtZeit(frames[i].time * 1000), (i) => {
      if (aktiv) aktiv.setOpacity(0);
      aktiv = ebenen[i]; aktiv.setOpacity(0.8);
    });
    return k;
  }

  // ---------- Prognosekarten: Niederschlag aus AROME (GeoSphere) und ECMWF (Open-Meteo) ----------
  const GITTER_AROME = { lat0: 46.3, dlat: 0.12, nlat: 24, lon0: 9.4, dlon: 0.18, nlon: 44 };
  const GITTER_ECMWF = { lat0: 46.25, dlat: 0.25, nlat: 13, lon0: 9.25, dlon: 0.25, nlon: 33 };
  const punkte = (g) => {
    const p = [];
    for (let i = 0; i < g.nlat; i++) for (let j = 0; j < g.nlon; j++) p.push([+(g.lat0 + i * g.dlat).toFixed(3), +(g.lon0 + j * g.dlon).toFixed(3)]);
    return p;
  };

  async function holeArome(fortschritt) {
    const p = punkte(GITTER_AROME);
    const teile = []; for (let i = 0; i < p.length; i += 220) teile.push(p.slice(i, i + 220));
    let zeiten = null; const werte = new Array(p.length);
    let fertig = 0;
    // höchstens drei Abfragen gleichzeitig (GeoSphere-Limit 5/s)
    const arbeite = async (k) => {
      const u = `${HZ.config.api.geosphere}/${HZ.config.api.aromeDataset}?parameters=tp&output_format=geojson&`
        + teile[k].map((q) => `lat_lon=${q[0]},${q[1]}`).join('&');
      const d = await fetch(u).then((r) => { if (!r.ok) throw new Error(`GeoSphere HTTP ${r.status}`); return r.json(); });
      zeiten = d.timestamps.map((s) => Date.parse(s));
      d.features.forEach((f, n) => { werte[k * 220 + n] = HZ.api.stundenwerte(f.properties.parameters.tp.data); });
      fortschritt(++fertig, teile.length);
    };
    for (let k = 0; k < teile.length; k += 3) await Promise.all([0, 1, 2].filter((n) => k + n < teile.length).map((n) => arbeite(k + n)));
    return { gitter: GITTER_AROME, zeiten, werte };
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
  const STUFEN_H = [[0.1, '#c5e4fb'], [0.5, '#8cc8f5'], [1, '#4aa3ec'], [2, '#1c7ed6'], [5, '#1b4fbf'], [10, '#7b2cbf'], [20, '#c2255c']];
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

  function prognose() {
    const status = document.getElementById('prognosekarten-status');
    status.hidden = false;
    status.textContent = 'Niederschlagsdaten werden geladen …';

    // Karten sofort anlegen, Daten kommen nach (zuerst ECMWF, AROME ersetzt die ersten ca. 2,5 Tage, sobald geladen)
    const k1 = neueKarte('karte-rr');
    ortMarker(k1);
    const ov1 = L.imageOverlay('data:,', GRENZEN, { attribution: 'AROME: GeoSphere Austria · ECMWF: Open-Meteo' }).addTo(k1);
    const c1 = document.createElement('canvas');
    legende(document.getElementById('legende-rr'), STUFEN_H, 'mm pro Stunde');
    const k2 = neueKarte('karte-summe');
    ortMarker(k2);
    const ov2 = L.imageOverlay('data:,', GRENZEN).addTo(k2);
    const c2 = document.createElement('canvas');
    legende(document.getElementById('legende-summe'), STUFEN_S, 'mm im Zeitraum');

    const start = Math.floor(Date.now() / STUNDE) * STUNDE + STUNDE;
    const stunden = []; for (let t = start; t < start + HZ.config.prognoseTage * 24 * STUNDE; t += STUNDE) stunden.push(t);
    const { lats, lons } = rasterKoordinaten();
    const von = document.getElementById('summe-von'), bis = document.getElementById('summe-bis');
    const band = document.getElementById('summe-band'), lab = document.getElementById('summe-label');
    von.max = bis.max = stunden.length;
    von.value = 0; bis.value = Math.min(24, stunden.length);
    const marken = document.getElementById('summe-marken');
    marken.innerHTML = '';
    stunden.forEach((t, i) => {
      if (HZ.zeit.teile(t).stunde !== 0) return;
      const m = document.createElement('span');
      m.style.left = `${(i / stunden.length) * 100}%`;
      m.textContent = HZ.zeit.tagLabel(t);
      marken.appendChild(m);
    });

    let felder = [], quelle = [], zl = null;
    const summe = () => {
      if (!felder.length) return;
      let a = +von.value, b = +bis.value;
      if (a > b) [a, b] = [b, a];
      if (a === b) b = Math.min(stunden.length, a + 1);
      band.style.left = `${(a / stunden.length) * 100}%`;
      band.style.width = `${((b - a) / stunden.length) * 100}%`;
      const f = new Float32Array(RB * RH);
      for (let h = a; h < b; h++) { const g = felder[h]; for (let n = 0; n < f.length; n++) f[n] += Number.isNaN(g[n]) ? 0 : g[n]; }
      lab.textContent = `${fmtZeit(stunden[a] - STUNDE)} bis ${fmtZeit(stunden[b - 1])} (${b - a} Stunden)`;
      ov2.setUrl(zeichneRaster(c2, f, STUFEN_S));
    };
    von.oninput = summe; bis.oninput = summe;

    // je Stunde ein Feld auf dem Darstellungsraster
    const aufbauen = (A, E) => {
      const aIdx = A ? new Map(A.zeiten.map((t, i) => [t, i])) : new Map();
      const eIdx = E ? new Map(E.zeiten.map((t, i) => [t, i])) : new Map();
      quelle = [];
      felder = stunden.map((t) => {
        const f = new Float32Array(RB * RH).fill(NaN);
        let q = null, ti = null;
        if (aIdx.has(t)) { q = A; ti = aIdx.get(t); quelle.push('AROME'); } else if (eIdx.has(t)) { q = E; ti = eIdx.get(t); quelle.push('ECMWF'); } else quelle.push('–');
        if (q) for (let y = 0; y < RH; y++) for (let x = 0; x < RB; x++) f[y * RB + x] = probe(q, ti, lats[y], lons[x]);
        return f;
      });
      const i = zl ? zl.index() : 0;
      if (zl) zl.stop();
      zl = zeitleiste(document.getElementById('zeit-rr'), stunden.length, (n) => `${fmtZeit(stunden[n])} · ${quelle[n]}`,
        (n) => ov1.setUrl(zeichneRaster(c1, felder[n], STUFEN_H)), i);
      summe();
    };

    (async () => {
      const aP = holeArome((a, b) => { status.textContent = `AROME wird geladen … ${a} von ${b}`; });
      let E = null;
      try { E = await holeEcmwf(); aufbauen(null, E); status.textContent = 'ECMWF geladen, AROME wird geladen …'; } catch (e) { console.error(e); }
      try {
        aufbauen(await aP, E);
        status.hidden = true;
      } catch (e) {
        console.error(e);
        status.textContent = E ? 'AROME derzeit nicht verfügbar, Karten zeigen nur ECMWF.' : `Niederschlagsdaten konnten nicht geladen werden: ${e.message}`;
      }
    })();
    return [k1, k2];
  }

  // ---------- Tabs: Karten erst beim ersten Öffnen anlegen ----------
  const angelegt = {};
  function zeige(tab) {
    try {
      if (tab === 'wetterkarten') {
        if (!angelegt.wetter) {
          angelegt.wetter = [satellit(), radar()];
          // Blitzortung.org-Live-Karte (Einbettung laut map.blitzortung.org/mapexample.html), Ausschnitt Österreich
          document.getElementById('blitzkarte').src = 'https://map.blitzortung.org/index.php?interactive=1&NavigationControl=1'
            + '&FullScreenControl=0&Cookies=0&InfoDiv=0&MenuButtonDiv=1&ScaleControl=1&LinksCheckboxChecked=0'
            + '&MapStyle=0#7/47.6/13.3';
        }
        angelegt.wetter.forEach((k) => k.invalidateSize());
      }
      if (tab === 'prognosekarten') {
        if (!angelegt.prog) angelegt.prog = prognose();
        angelegt.prog.forEach((k) => k.invalidateSize());
      }
    } catch (e) {
      console.error(e);
      const s = document.getElementById(tab === 'wetterkarten' ? 'wetterkarten-status' : 'prognosekarten-status');
      s.hidden = false; s.textContent = `Karte konnte nicht geladen werden: ${e.message}`;
    }
  }

  return { zeige, sonnenhoehe };
})();
