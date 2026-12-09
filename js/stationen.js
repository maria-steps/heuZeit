// Messwerte der 5 nächstgelegenen GeoSphere-Wetterstationen (TAWES, 10-Minuten-Werte, letzte 24 h)
HZ.stationen = (() => {
  const API = 'https://dataset.api.hub.geosphere.at/v1/station/historical/tawes-v1-10min';
  const NS = 'http://www.w3.org/2000/svg';
  const STUNDE = 3600e3;
  const FARBE = { temp: '#d6336c', rf: '#0ca678', rr: '#1c7ed6', sonne: '#f59f00', gitter: '#dee2e6', text: '#495057', laufend: '#74c0fc' };
  const $ = (s) => document.querySelector(s);

  let meta = null;       // Promise der Stationsliste
  let fuerOrt = null;    // Schlüssel des Orts, für den die Auswahl gilt
  let anfrage = 0;       // nur die jüngste Anfrage zeichnen
  let aktuell = null;    // gewählte Station
  let geladen = 0;       // Zeitpunkt der letzten Abfrage (nach 10 min neu laden)

  const ladeMeta = () => meta || (meta = fetch(`${API}/metadata`).then((r) => {
    if (!r.ok) throw new Error(`GeoSphere HTTP ${r.status}`);
    return r.json();
  }).catch((e) => { meta = null; throw e; }));

  const km = (s, ort) => Math.hypot((s.lat - ort.lat) * 111.2, (s.lon - ort.lon) * 111.2 * Math.cos(ort.lat * Math.PI / 180));

  function naechste(stationen, ort) {
    const aktiv = stationen.filter((s) => s.is_active)
      .map((s) => ({ ...s, km: km(s, ort) })).sort((a, b) => a.km - b.km);
    const wahl = aktiv.slice(0, 5);
    // mindestens eine offizielle Station: sonst die nächste offizielle statt der fünften aufnehmen
    if (!wahl.some(offiziell)) {
      const off = aktiv.find(offiziell);
      if (off) wahl[4] = off;
    }
    return wahl;
  }

  // GeoSphere-Stationen des TAWES-Messnetzes haben 5-stellige Nummern; 8989xxx sind Zusatzstationen
  // (z. B. Stadtmessnetze, Test- und Sonderstandorte), nicht Teil des offiziellen Messnetzes.
  const offiziell = (s) => /^\d{5}$/.test(s.id);
  const name = (s) => s.name.toLowerCase().replace(/(^|[\s/\-(])\S/g, (c) => c.toUpperCase());
  const fmt = (ms, opt) => new Date(ms).toLocaleString('de-AT', { timeZone: HZ.config.zeitzone, ...opt });
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16);

  async function zeige() {
    const ort = HZ.app && HZ.app.ort();
    const status = $('#stationen-status'), auswahl = $('#station-wahl');
    if (!ort) {
      status.hidden = false; status.textContent = 'Bitte zuerst im Reiter „heuZeit“ einen Ort wählen.';
      auswahl.hidden = true; $('#stationen-grafik').innerHTML = '';
      fuerOrt = null;
      return;
    }
    const schluessel = `${ort.lat},${ort.lon}`;
    if (fuerOrt === schluessel) {
      if (Date.now() - geladen > 10 * 60e3 && aktuell) lade(aktuell).catch(fehler);
      return;
    }
    fuerOrt = schluessel;
    status.hidden = false; status.textContent = 'Stationen werden gesucht …';
    try {
      const m = await ladeMeta();
      const wahl = naechste(m.stations, ort);
      auswahl.innerHTML = wahl.map((s, i) => `<option value="${i}">${name(s)} (${s.altitude} m, ${s.km.toFixed(1).replace('.', ',')} km) · ${offiziell(s) ? 'offizielle Station' : 'Zusatzstation'}</option>`).join('');
      auswahl.hidden = false;
      // vorausgewählt: die nächste offizielle Station
      const start = Math.max(0, wahl.findIndex(offiziell));
      auswahl.value = String(start);
      auswahl.onchange = () => lade(wahl[+auswahl.value]).catch(fehler);
      await lade(wahl[start]);
    } catch (e) {
      fuerOrt = null;
      fehler(e);
    }
  }

  function fehler(e) {
    console.error(e);
    const status = $('#stationen-status');
    status.hidden = false; status.textContent = `Stationsdaten derzeit nicht verfügbar (${e.message}).`;
  }

  async function lade(st) {
    const status = $('#stationen-status');
    const nr = ++anfrage;
    aktuell = st; geladen = Date.now();
    status.hidden = false; status.textContent = `Messwerte von ${name(st)} werden geladen …`;
    const ende = Date.now();
    const start = Math.floor((ende - 24 * STUNDE) / STUNDE) * STUNDE;
    const url = `${API}?parameters=TL,RF,RR,SO&station_ids=${st.id}&start=${iso(start)}&end=${iso(ende)}&output_format=geojson`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`GeoSphere HTTP ${r.status}`);
    const j = await r.json();
    if (nr !== anfrage) return;
    const p = j.features[0].properties.parameters;
    const zeiten = j.timestamps.map((t) => Date.parse(t));
    const d = { zeiten, t: p.TL.data, rf: p.RF.data, rr: p.RR.data, so: p.SO.data };
    // Nur bis zum letzten vorhandenen Messwert
    let n = zeiten.length;
    while (n > 0 && d.t[n - 1] == null && d.rr[n - 1] == null) n--;
    if (!n) throw new Error('keine Messwerte');
    for (const k of Object.keys(d)) d[k] = d[k].slice(0, n);
    status.hidden = true;
    $('#station-art').textContent = offiziell(st)
      ? `Offizielle Wetterstation der GeoSphere Austria (TAWES-Messnetz, Nr. ${st.id}).`
      : `Zusatzstation der GeoSphere Austria (Nr. ${st.id}), nicht Teil des offiziellen TAWES-Messnetzes, z. B. Stadt- oder Sondermessnetz.`;
    zeichne($('#stationen-grafik'), d, st, start);
  }

  // Stundensummen: Zeitstempel = Ende des 10-Minuten-Intervalls, Stunde hh enthält hh-1:10 … hh:00
  function stunden(d) {
    const h = new Map();
    d.zeiten.forEach((t, i) => {
      const ende = Math.ceil(t / STUNDE) * STUNDE;
      const e = h.get(ende) || { ende, rr: 0, so: 0, n: 0, nrr: 0, nso: 0 };
      if (d.rr[i] != null) { e.rr += d.rr[i]; e.nrr++; }
      if (d.so[i] != null) { e.so += d.so[i] / 60; e.nso++; }
      e.n++;
      h.set(ende, e);
    });
    return [...h.values()].sort((a, b) => a.ende - b.ende);
  }

  function el(name, attrs = {}, eltern) {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (eltern) eltern.appendChild(e);
    return e;
  }
  function text(eltern, x, y, s, attrs = {}) {
    const e = el('text', { x, y, fill: FARBE.text, 'font-size': 10, ...attrs }, eltern);
    e.textContent = s;
    return e;
  }

  function zeichne(container, d, st, start) {
    container.innerHTML = '';
    const B = 760, L = 40, R = 40;
    const Y = { t: 10, tH: 140, so: 180, soH: 44, rr: 250, rrH: 70, achse: 340, gesamt: 356 };
    const letzte = d.zeiten[d.zeiten.length - 1];
    // Das Metadaten-Feld has_sunshine ist unzuverlässig (überall false): an den Messwerten erkennen
    const hatSonne = d.so.some((v) => v != null);
    const ende = Math.ceil(letzte / STUNDE) * STUNDE;
    const x = (t) => L + (t - start) / (ende - start) * (B - L - R);
    const svg = el('svg', { viewBox: `0 0 ${B} ${Y.gesamt}`, class: 'stationsgrafik', role: 'img', 'aria-label': `Messwerte ${name(st)}` }, container);

    // Stundengitter und Zeitachse
    for (let t = start; t <= ende; t += STUNDE) {
      const h = parseInt(fmt(t, { hour: '2-digit', hourCycle: 'h23' }), 10);
      if (h % 3) continue;
      el('line', { x1: x(t), x2: x(t), y1: Y.t, y2: Y.rr + Y.rrH, stroke: h === 0 ? '#868e96' : FARBE.gitter, 'stroke-dasharray': h === 0 ? '' : '2,3' }, svg);
      text(svg, x(t), Y.achse, `${String(h).padStart(2, '0')}`, { 'text-anchor': 'middle' });
      if (h === 0) text(svg, x(t) + 3, Y.t + 10, fmt(t, { weekday: 'short', day: '2-digit', month: '2-digit' }), { 'font-weight': 600 });
    }

    // Temperatur und Luftfeuchte (10-Minuten-Werte)
    const tw = d.t.filter((v) => v != null);
    const tMin = Math.floor(Math.min(...tw) - 1), tMax = Math.ceil(Math.max(...tw) + 1);
    const yT = (v) => Y.t + Y.tH - (v - tMin) / (tMax - tMin) * Y.tH;
    const yF = (v) => Y.t + Y.tH - v / 100 * Y.tH;
    const schritt = Math.max(1, Math.ceil((tMax - tMin) / 5));
    for (let v = Math.ceil(tMin / schritt) * schritt; v <= tMax; v += schritt) {
      el('line', { x1: L, x2: B - R, y1: yT(v), y2: yT(v), stroke: v === 0 ? '#74c0fc' : FARBE.gitter, 'stroke-width': 0.7 }, svg);
      text(svg, L - 4, yT(v) + 4, `${v}°`, { 'text-anchor': 'end', fill: FARBE.temp });
    }
    for (const v of [0, 50, 100]) text(svg, B - R + 4, yF(v) + 4, `${v}%`, { fill: FARBE.rf });
    const pfad = (werte, y) => {
      let s = '', an = false;
      werte.forEach((v, i) => {
        if (v == null) { an = false; return; }
        s += `${an ? 'L' : 'M'}${x(d.zeiten[i]).toFixed(1)},${y(v).toFixed(1)}`; an = true;
      });
      return s;
    };
    el('path', { d: pfad(d.rf, yF), fill: 'none', stroke: FARBE.rf, 'stroke-width': 1.4 }, svg);
    el('path', { d: pfad(d.t, yT), fill: 'none', stroke: FARBE.temp, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);

    // Stündlicher Niederschlag und Sonnenschein; letzte Stunde = Summe der bisherigen 10-Minuten-Werte
    const h = stunden(d);
    const rrMax = Math.max(1, ...h.map((e) => e.rr));
    const yR = (v) => Y.rr + Y.rrH - v / rrMax * Y.rrH;
    el('line', { x1: L, x2: B - R, y1: yR(0), y2: yR(0), stroke: '#adb5bd' }, svg);
    text(svg, L - 4, Y.rr + 8, `${+rrMax.toFixed(1)}`.replace('.', ','), { 'text-anchor': 'end' });
    text(svg, L - 4, yR(0) + 4, '0', { 'text-anchor': 'end' });
    text(svg, B - R + 4, Y.rr + Y.rrH / 2, 'mm/h', { fill: FARBE.rr });
    const ySo = (v) => Y.so + Y.soH - v / 60 * Y.soH;
    el('line', { x1: L, x2: B - R, y1: ySo(0), y2: ySo(0), stroke: '#adb5bd' }, svg);
    text(svg, L - 4, ySo(60) + 8, '60', { 'text-anchor': 'end' });
    text(svg, L - 4, ySo(0) + 4, '0', { 'text-anchor': 'end' });
    text(svg, B - R + 4, Y.so + Y.soH / 2, 'min', { fill: FARBE.sonne });
    const bw = x(STUNDE) - x(0);
    h.forEach((e) => {
      const laufend = e.ende > letzte;
      const x0 = x(e.ende - STUNDE) + 1, w = bw - 2;
      const bis = laufend ? ` (laufende Stunde bis ${fmt(letzte, { hour: '2-digit', minute: '2-digit' })})` : '';
      const von = `${fmt(e.ende - STUNDE, { hour: '2-digit', minute: '2-digit' })}–${fmt(e.ende, { hour: '2-digit', minute: '2-digit' })}`;
      if (e.nrr) {
        const r = el('rect', { x: x0, width: w, y: yR(e.rr), height: Math.max(e.rr > 0 ? 1 : 0, yR(0) - yR(e.rr)), fill: laufend ? FARBE.laufend : FARBE.rr }, svg);
        el('title', {}, r).textContent = `${von}: ${e.rr.toFixed(1).replace('.', ',')} mm${bis}`;
        if (e.rr >= 0.05) text(svg, x0 + w / 2, yR(e.rr) - 2, e.rr.toFixed(1).replace('.', ','), { 'text-anchor': 'middle', 'font-size': 8, fill: FARBE.rr });
      }
      if (hatSonne && e.nso) {
        const r = el('rect', { x: x0, width: w, y: ySo(e.so), height: ySo(0) - ySo(e.so), fill: FARBE.sonne, 'fill-opacity': laufend ? 0.5 : 1 }, svg);
        el('title', {}, r).textContent = `${von}: ${Math.round(e.so)} min Sonne${bis}`;
      }
      if (laufend) {
        el('rect', { x: x0 - 1, width: bw, y: Y.so, height: Y.rr + Y.rrH - Y.so, fill: 'none', stroke: '#868e96', 'stroke-dasharray': '2,2' }, svg);
      }
    });
    if (!hatSonne) text(svg, (L + B - R) / 2, Y.so + Y.soH / 2 + 4, 'An dieser Station wird kein Sonnenschein gemessen.', { 'text-anchor': 'middle', fill: '#868e96' });
    text(svg, L, Y.rr - 6, 'Niederschlag pro Stunde', { 'font-weight': 600, fill: FARBE.rr });
    text(svg, L, Y.so - 6, 'Sonnenschein pro Stunde', { 'font-weight': 600, fill: FARBE.sonne });

    // Aktuelle Werte
    const zuletzt = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
    const lt = zuletzt(d.t), lf = zuletzt(d.rf), lh = h[h.length - 1];
    $('#stationen-jetzt').innerHTML = `<b>${fmt(letzte, { hour: '2-digit', minute: '2-digit' })} Uhr:</b> `
      + `<span style="color:${FARBE.temp}">${lt == null ? '–' : lt.toFixed(1).replace('.', ',')} °C</span> · `
      + `<span style="color:${FARBE.rf}">${lf == null ? '–' : Math.round(lf)} % Luftfeuchte</span> · `
      + `<span style="color:${FARBE.rr}">${lh.rr.toFixed(1).replace('.', ',')} mm seit ${fmt(lh.ende - STUNDE, { hour: '2-digit', minute: '2-digit' })}</span>`;
  }

  return { zeige };
})();
