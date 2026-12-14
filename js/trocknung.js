// Heutrocknung: stündliche Trocknungsbilanz ab dem Mähen, Ampel und Puffer für Modellfehler
// Grundlage: DWD-Heutrocknungsmodell (Verdunstungssummen, Gleichgewichtsfeuchte, Regen), siehe Info-Tab.
HZ.trocknung = (() => {
  const C = HZ.config;
  const T = () => C.trocknung;
  const { STUNDE, teile, tagLabel, zeitLabel } = HZ.zeit;
  const $ = (s) => document.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg';

  const STUFE = { gruen: 0, gelb: 1, rot: 2, grau: 3 };
  const schlechter = (a, b) => (STUFE[b] > STUFE[a] ? b : a);
  const f1 = (v) => (v == null ? '–' : (+v).toFixed(1).replace('.', ','));
  const uhr = (ms) => `${String(teile(ms).stunde).padStart(2, '0')}:00`;
  const tagKey = (ms) => { const t = teile(ms); return `${t.tag}.${t.monat}`; };

  // ---------- Einstellungen ----------
  const STANDARD = { verfahren: 'warm', arbeit: 2, puffer: 2, v: 2 };
  function einstellungen() {
    try {
      const alt = JSON.parse(localStorage.getItem('hz:trocknung') || '{}');
      // ältere Speicherstände (Standard 3/3): nur das Verfahren übernehmen
      if (alt.v !== STANDARD.v) return { ...STANDARD, ...(alt.verfahren ? { verfahren: alt.verfahren } : {}) };
      return { ...STANDARD, ...alt };
    } catch (e) { return { ...STANDARD }; }
  }
  function speichere(e) { try { localStorage.setItem('hz:trocknung', JSON.stringify(e)); } catch (x) { /* egal */ } }

  // ---------- Rechnung ----------
  // Niederschlag der 24 Stunden vor Index i (Hauptmodell; vor Prognosebeginn der gemessene/gerechnete Vorregen)
  function vorregen(d, r, i) {
    let s = 0;
    for (let j = Math.max(0, i - 24); j < i; j++) s += r.rr[j] || 0;
    if (i < 24 && d.vorregen24 != null) s += d.vorregen24 * (24 - i) / 24;
    return s;
  }

  // Mähzeitpunkt eines Tages: erste Stunde im Mähzeitraum, in der der Tau abgetrocknet ist
  function maehStunden(d, r) {
    const P = T();
    const tage = new Map();
    d.zeiten.forEach((t, i) => {
      const h = teile(t).stunde;
      if (h < P.maehenVon || h > P.maehenBis) return;
      const k = tagKey(t);
      if (!tage.has(k)) tage.set(k, []);
      tage.get(k).push(i);
    });
    const out = [];
    for (const idx of tage.values()) {
      const trocken = idx.find((i) => r.t[i] != null && r.td[i] != null && r.t[i] - r.td[i] >= P.maehenTauAbstand);
      out.push({ i0: trocken ?? idx[idx.length - 1], tauNass: trocken == null });
    }
    return out;
  }

  function simuliere(d, r, i0, v, e) {
    const P = T();
    const n = d.zeiten.length;
    const nass = vorregen(d, r, i0);
    const maehTag = tagKey(d.zeiten[i0]);
    let bil = 0, einfuhr = null, tauNaechte = 0, neustarts = 0;
    let ev = { summe: 0, stunden: 0, abgezogen: 0, neustart: false };
    let nacht = { stunden: 0, gezaehlt: false };
    const verlauf = [];
    for (let i = i0; i < n; i++) {
      let et = r.et0[i] ?? 0;
      if (nass > P.vorregenGrenze && tagKey(d.zeiten[i]) === maehTag) et *= P.vorregenFaktor;
      bil += et;

      // Regen: kleine Ereignisse ignorieren, größere doppelt abziehen, starke setzen zurück
      const rr = r.rrRegen[i] || 0;
      if (rr >= C.trockenHauptmodell) {
        ev.summe += rr; ev.stunden++;
        const abzug = ev.summe < P.regenIgnorieren ? 0 : P.regenFaktor * ev.summe;
        bil -= abzug - ev.abgezogen; ev.abgezogen = abzug;
        if (!ev.neustart && ev.summe >= P.regenIgnorieren && (ev.summe >= P.regenNeustart || ev.stunden >= 3)) {
          bil = Math.min(bil, 0.12 * v.ziel); ev.neustart = true; neustarts++;
        }
      } else ev = { summe: 0, stunden: 0, abgezogen: 0, neustart: false };

      // Tau: Nachtstunden mit kleinem Taupunktabstand
      if (d.istTag[i] === 0) {
        if (r.t[i] != null && r.td[i] != null && r.t[i] - r.td[i] <= P.tauAbstand) nacht.stunden++;
        if (!nacht.gezaehlt && nacht.stunden >= P.tauStunden) { bil -= P.tauAbzug; nacht.gezaehlt = true; tauNaechte++; }
      } else nacht = { stunden: 0, gezaehlt: false };

      bil = Math.max(0, bil);
      verlauf.push(bil);

      const h = teile(d.zeiten[i]).stunde;
      if (i > i0 && bil >= v.ziel && h >= P.einfahrenVon && h + e.arbeit <= P.einfahrenBis
        && r.rf[i] != null && r.rf[i] <= v.rfMax && rr < C.trockenHauptmodell) { einfuhr = i; break; }
    }
    return { i0, einfuhr, verlauf, tauNaechte, neustarts, vorregen: nass };
  }

  function bewerte(d, r, k, v, e) {
    const P = T();
    const n = d.zeiten.length;
    const s = simuliere(d, r, k.i0, v, e);
    const gruende = [];
    let ampel = 'gruen';
    const add = (stufe, text) => { gruende.push({ stufe, text }); if (stufe !== 'info') ampel = schlechter(ampel, stufe); };
    const z = (i) => `${tagLabel(d.zeiten[i])} ${uhr(d.zeiten[i])}`;

    if (s.einfuhr == null) {
      const rest = n - k.i0;
      if (rest < v.feldStundenMax) add('grau', `Die Prognose endet, bevor das Heu trocken genug ist (${f1(s.verlauf[s.verlauf.length - 1])} von ${f1(v.ziel)} mm erreicht).`);
      else add('rot', `Das Heu wird in der Prognose nicht trocken genug (${f1(Math.max(...s.verlauf))} von ${f1(v.ziel)} mm).`);
      return { ...s, ampel, gruende, ende: null, pufferEnde: null };
    }
    const ende = s.einfuhr + e.arbeit;
    const pufferEnde = ende + e.puffer;
    const bis = Math.min(n, pufferEnde);
    const feld = s.einfuhr - k.i0;

    // Regen AROME oder ICON-D2 (sonst ECMWF): auf dem Schnittgut und beim Einfahren / im Puffer
    let ev = 0, evStart = null;
    for (let i = k.i0; i <= Math.min(n, ende); i++) {
      const rr = i < ende ? r.rrRegen[i] || 0 : 0;
      if (rr >= C.trockenHauptmodell) { if (evStart == null) evStart = i; ev += rr; continue; }
      if (evStart != null) {
        if (ev >= P.regenIgnorieren) add('rot', `Regen auf dem Schnittgut: ${f1(ev)} mm ab ${z(evStart)} (AROME/ICON-D2).`);
        else add('gelb', `Etwas Regen auf dem Schnittgut: ${f1(ev)} mm ab ${z(evStart)}.`);
      }
      ev = 0; evStart = null;
    }
    for (let i = ende; i < bis; i++) {
      if ((r.rrRegen[i] || 0) >= C.trockenHauptmodell) { add('rot', `Regen schon ${i - ende + 1} h nach dem Einfahren (${z(i)}), Puffer zu knapp.`); break; }
    }
    if (pufferEnde > n) add('gelb', 'Der Puffer nach dem Einfahren reicht über das Ende der Prognose hinaus.');

    // andere Modelle / Ensemble
    let iR = null, rMax = 0;
    for (let i = k.i0; i < bis; i++) if ((r.rrAndereMax[i] || 0) > P.risikoAndere && (r.rrAndereMax[i] > rMax)) { rMax = r.rrAndereMax[i]; iR ??= i; }
    if (iR != null) add('gelb', `Ein anderes Modell oder das Ensemble (C-LAEF 90 %) zeigt Regen bis ${f1(rMax)} mm/h, erstmals ${z(iR)}.`);

    // Gewitter
    let capeMax = 0, iC = null, regenSignal = false;
    for (let i = k.i0; i < bis; i++) {
      if ((r.cape[i] || 0) > capeMax) { capeMax = r.cape[i]; iC = i; }
      if ((r.rrAndereMax[i] || 0) >= 0.1 || (r.rrRegen[i] || 0) >= 0.1) regenSignal = true;
    }
    if (capeMax >= P.capeRot && regenSignal) add('rot', `Gewittergefahr: CAPE ${Math.round(capeMax)} J/kg (${z(iC)}) und Regen in mindestens einem Modell.`);
    else if (capeMax >= P.capeGelb) add('gelb', `Gewitterneigung: CAPE bis ${Math.round(capeMax)} J/kg (${z(iC)}).`);

    // Böen
    let bMax = 0, iB = null;
    for (let i = k.i0; i < bis; i++) if ((r.boeen[i] || 0) > bMax) { bMax = r.boeen[i]; iB = i; }
    if (bMax >= P.boeenRot) add('rot', `Sturmböen bis ${Math.round(bMax)} km/h (${z(iB)}).`);
    else if (bMax >= P.boeenGelb) add('gelb', `Böen bis ${Math.round(bMax)} km/h (${z(iB)}), Schwad kann verwehen.`);

    // Feldliegezeit
    if (feld > v.feldStundenMax) add('rot', `Trocknet sehr langsam: ${feld} Stunden am Feld.`);
    else if (feld > v.feldStundenGut) add('gelb', `Lange Feldliegezeit: ${feld} Stunden.`);

    // Tau, Vorregen, Mähbeginn
    if (s.tauNaechte) add('gelb', `${s.tauNaechte === 1 ? 'Eine Taunacht' : `${s.tauNaechte} Taunächte`}: Nachtschwad empfohlen.`);
    if (k.tauNass) add('gelb', `Der Bestand ist bis ${uhr(d.zeiten[k.i0])} vermutlich noch taunass.`);
    if (s.vorregen > 10) add('gelb', `Viel Vorregen (${f1(s.vorregen)} mm in 24 h): nasser Boden bremst am Mähtag.`);
    else if (s.vorregen > P.vorregenGrenze) add('info', `Vorregen ${f1(s.vorregen)} mm: der Mähtag trocknet etwas langsamer.`);
    if (s.neustarts) add('info', 'Nach dem Regen beginnt die Trocknung fast von vorne.');

    // Modell
    const quellen = new Set(r.quelle.slice(k.i0, bis));
    if (!quellen.has('arome')) add('info', 'Ganz außerhalb der AROME-Reichweite, nur ICON-D2/ECMWF: unsicherer.');
    else if (quellen.size > 1) add('info', 'Teilweise nach dem Ende von AROME, dort nur ICON-D2/ECMWF.');

    return { ...s, ampel, gruende, ende, pufferEnde, feld };
  }

  // ---------- Darstellung ----------
  function el(name, attrs = {}, eltern) {
    const x = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) x.setAttribute(k, v);
    if (eltern) eltern.appendChild(x);
    return x;
  }

  // Zeitstreifen: Trocknungsfortschritt (grüne Fläche), Regen (blau), Einfahren (gold), Puffer (schraffiert)
  function streifen(d, r, b, v) {
    const n = d.zeiten.length;
    const i1 = Math.min(n, b.pufferEnde ?? (b.i0 + b.verlauf.length));
    const anz = i1 - b.i0;
    const PX = 7, H = 54, OBEN = 14, U = 14;
    const B = Math.max(anz * PX, 1);
    const svg = el('svg', { viewBox: `0 0 ${B} ${OBEN + H + U}`, class: 'streifen', width: B, height: OBEN + H + U });
    const defs = el('defs', {}, svg);
    const pat = el('pattern', { id: `p${b.i0}`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: '#e8590c', 'stroke-width': 2.5, 'stroke-opacity': 0.5 }, pat);

    const xs = (i) => (i - b.i0) * PX;
    const yB = (mm) => OBEN + H - Math.min(1, mm / v.ziel) * H;
    for (let i = b.i0; i < i1; i++) {
      el('rect', { x: xs(i), y: OBEN, width: PX + 0.2, height: H, fill: d.istTag[i] === 1 ? '#fffdf0' : '#e8ecf3' }, svg);
      const h = teile(d.zeiten[i]).stunde;
      if (h === 0) {
        el('line', { x1: xs(i), x2: xs(i), y1: 0, y2: OBEN + H, stroke: '#868e96' }, svg);
      }
      if (h === 0 || i === b.i0) {
        const t = el('text', { x: xs(i) + 3, y: 10, 'font-size': 10, fill: '#495057', 'font-weight': 600 }, svg);
        t.textContent = tagLabel(d.zeiten[i]);
      }
      if (h % 6 === 0 && h !== 0) {
        const t = el('text', { x: xs(i), y: OBEN + H + 11, 'font-size': 9, fill: '#868e96', 'text-anchor': 'middle' }, svg);
        t.textContent = String(h).padStart(2, '0');
      }
    }
    // Fortschritt
    let p = `M${xs(b.i0)},${OBEN + H}`;
    b.verlauf.forEach((mm, k) => { if (b.i0 + k < i1) p += `L${xs(b.i0 + k)},${yB(mm)}L${xs(b.i0 + k) + PX},${yB(mm)}`; });
    p += `L${xs(b.i0 + Math.min(b.verlauf.length, anz))},${OBEN + H}Z`;
    el('path', { d: p, fill: '#2f9e44', 'fill-opacity': 0.35, stroke: '#2f9e44', 'stroke-width': 1 }, svg);
    el('line', { x1: 0, x2: B, y1: OBEN, y2: OBEN, stroke: '#2f9e44', 'stroke-dasharray': '3,3' }, svg);
    // Einfahren und Puffer
    if (b.einfuhr != null) {
      el('rect', { x: xs(b.einfuhr), y: OBEN, width: (Math.min(b.ende, i1) - b.einfuhr) * PX, height: H, fill: '#e9c46a', 'fill-opacity': 0.85 }, svg);
      if (b.pufferEnde > b.ende) el('rect', { x: xs(b.ende), y: OBEN, width: (i1 - b.ende) * PX, height: H, fill: `url(#p${b.i0})`, stroke: '#e8590c', 'stroke-width': 1 }, svg);
    }
    // Regen: Hauptmodell (blau) und Risiko anderer Modelle (hellblau)
    for (let i = b.i0; i < i1; i++) {
      const a = r.rrAndereMax[i] || 0, m = r.rrRegen[i] || 0;
      if (a >= 0.1) el('rect', { x: xs(i) + 1, y: OBEN + H - Math.min(1, a / 2) * H * 0.6, width: PX - 2, height: Math.min(1, a / 2) * H * 0.6, fill: '#a5d8ff' }, svg);
      if (m >= 0.1) el('rect', { x: xs(i) + 1.5, y: OBEN + H - Math.min(1, m / 2) * H * 0.6, width: PX - 3, height: Math.min(1, m / 2) * H * 0.6, fill: '#1c7ed6' }, svg);
    }
    el('rect', { x: 0, y: OBEN, width: B, height: H, fill: 'none', stroke: '#adb5bd' }, svg);
    return svg;
  }

  const AMPELTEXT = { gruen: 'gut', gelb: 'möglich, mit Risiko', rot: 'nicht empfohlen', grau: 'Prognose zu kurz' };

  function zeichne(d, r) {
    const e = einstellungen();
    const v = C.trocknung.verfahren[e.verfahren] || C.trocknung.verfahren.warm;
    const box = $('#trocknung-liste');
    box.innerHTML = '';
    const ort = HZ.app.ort();
    $('#trocknung-ort').textContent = ort ? `${ort.name}${ort.zusatz ? ' · ' + ort.zusatz : ''}` : '';
    $('#trocknung-vorregen').textContent = d.vorregen24 == null ? ''
      : `Niederschlag der letzten 24 Stunden vor Prognosebeginn: ${f1(d.vorregen24)} mm (${d.vorregenQuelle || 'ICON-D2/ECMWF'}).`;

    const kand = maehStunden(d, r).map((k) => ({ k, b: bewerte(d, r, k, v, e) }));
    if (!kand.length) { box.textContent = 'Keine Mähzeitpunkte im Prognosezeitraum.'; return; }

    const beste = kand.find((x) => x.b.ampel === 'gruen');
    const kopf = document.createElement('p');
    kopf.innerHTML = beste
      ? `<span class="ampel gruen"></span> <strong>Bester Mähtermin: ${zeitLabel(d.zeiten[beste.k.i0])}</strong>, einfahren ab ${zeitLabel(d.zeiten[beste.b.einfuhr])}.`
      : '<span class="ampel rot"></span> <strong>Kein Mähtermin mit grüner Ampel</strong> in der Prognose.';
    box.appendChild(kopf);

    // nur grüne Termine zeigen; die übrigen eingeklappt
    const gruen = kand.filter((x) => x.b.ampel === 'gruen');
    const rest = kand.filter((x) => x.b.ampel !== 'gruen');
    let ziel = box;
    const zeigeKand = (liste) => { for (const x of liste) zeigeEinen(x); };
    zeigeKand(gruen);
    if (rest.length) {
      const det = document.createElement('details');
      det.className = 'weitere-termine';
      det.innerHTML = `<summary>${gruen.length ? 'Weitere' : 'Alle'} Mähtermine anzeigen (${rest.length}, gelb/rot/grau)</summary>`;
      box.appendChild(det);
      ziel = det;
      zeigeKand(rest);
    }

    function zeigeEinen({ k, b }) {
      const c = document.createElement('div');
      c.className = `kandidat a-${b.ampel}`;
      const t0 = d.zeiten[k.i0];
      let zeile = `<div class="k-kopf"><span class="ampel ${b.ampel}"></span> <strong>Mähen ${zeitLabel(t0)}</strong>`;
      if (b.einfuhr != null) {
        zeile += ` → einfahren ${zeitLabel(d.zeiten[b.einfuhr])} bis ${uhr(d.zeiten[b.einfuhr] + e.arbeit * STUNDE)}`
          + `, trocken bleiben bis mind. ${zeitLabel(d.zeiten[b.einfuhr] + (e.arbeit + e.puffer) * STUNDE)}`;
      }
      zeile += ` <span class="k-ampeltext">${AMPELTEXT[b.ampel]}</span></div>`;
      if (b.einfuhr != null) {
        zeile += `<div class="klein">Feldliegezeit ${b.feld} h · Verdunstung ${f1(b.verlauf[b.verlauf.length - 1])} von ${f1(v.ziel)} mm`
          + ` · Luftfeuchte beim Einfahren ${Math.round(r.rf[b.einfuhr])} % (max. ${v.rfMax} %)</div>`;
      }
      c.innerHTML = zeile;
      const sc = document.createElement('div');
      sc.className = 'chart-scroll';
      sc.appendChild(streifen(d, r, b, v));
      c.appendChild(sc);
      if (b.gruende.length) {
        const ul = document.createElement('ul');
        ul.className = 'gruende';
        for (const g of b.gruende) {
          const li = document.createElement('li');
          li.innerHTML = `<span class="ampel ${g.stufe}"></span> `;
          li.appendChild(document.createTextNode(g.text));
          ul.appendChild(li);
        }
        c.appendChild(ul);
      }
      ziel.appendChild(c);
    }
  }

  // ---------- Bedienung ----------
  let letzte = null;
  function aktualisiere(d, r) {
    letzte = { d, r };
    $('#trocknung-leer').hidden = true;
    $('#trocknung-ergebnis').hidden = false;
    zeichne(d, r);
  }

  function init() {
    const e = einstellungen();
    const wahl = $('#trocknung-verfahren');
    for (const [key, v] of Object.entries(C.trocknung.verfahren)) {
      const l = document.createElement('label');
      l.innerHTML = `<input type="radio" name="verfahren" value="${key}"> `;
      l.appendChild(document.createTextNode(v.name));
      wahl.appendChild(l);
    }
    const sel = wahl.querySelector(`input[value="${e.verfahren}"]`) || wahl.querySelector('input');
    sel.checked = true;
    $('#trocknung-arbeit').value = e.arbeit;
    $('#trocknung-puffer').value = e.puffer;
    const neu = () => {
      const x = {
        v: STANDARD.v,
        verfahren: wahl.querySelector('input:checked').value,
        arbeit: Math.max(1, Math.min(12, parseInt($('#trocknung-arbeit').value, 10) || STANDARD.arbeit)),
        puffer: Math.max(0, Math.min(24, parseInt($('#trocknung-puffer').value, 10) || 0)),
      };
      speichere(x);
      if (letzte) zeichne(letzte.d, letzte.r);
    };
    wahl.addEventListener('change', neu);
    $('#trocknung-arbeit').addEventListener('change', neu);
    $('#trocknung-puffer').addEventListener('change', neu);
  }
  init();

  return { aktualisiere, simuliere, bewerte, maehStunden };
})();
