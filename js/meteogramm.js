// Meteogramm als SVG: Wolken, Sonne, Temperatur, Niederschlag, Heuernte-Fenster, Risikozeilen
HZ.meteogramm = (() => {
  const { teile, tagLabel, zeitLabel } = HZ.zeit;
  const NS = 'http://www.w3.org/2000/svg';
  const PX = 8; // Pixel pro Stunde
  const L = 44, R = 40;
  const Y = {
    tage: 0, tageH: 24,
    temp: 28, tempH: 170,
    wolken: 206, wolkenH: 60,
    rr: 270, rrH: 100,
    risiko: 376, risikoZeile: 20,
    risikoTitel: 14, // Platz für die Überschrift über jedem Block der Risikozeilen
    achse: 582, gesamt: 600,
  };
  const FARBE = {
    nacht: '#e8ecf3', tag: '#fff9db', sonne: '#ffd43b',
    wolke: '#5f6670', temp: '#d6336c', tBand: '#f6c4d4',
    rr: '#1c7ed6', rrBand: '#a5d8ff', schnee: '#9c36b5', schneeBand: '#e5dbff', rf: '#0ca678', tempNacht: '#f1f3f7', fenster: '#2f9e44', kuehl: '#f08c00', gitter: '#dee2e6', text: '#495057',
  };

  function el(name, attrs = {}, eltern) {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (eltern) eltern.appendChild(e);
    return e;
  }
  function text(eltern, x, y, s, attrs = {}) {
    const t = el('text', { x, y, 'font-size': 11, fill: FARBE.text, ...attrs }, eltern);
    t.textContent = s;
    return t;
  }

  // Linie mit Lücken bei fehlenden Werten; `nur` filtert Punkte
  function linienPfad(werte, x, y, nur = () => true) {
    let d = '', offen = false;
    werte.forEach((v, i) => {
      if (v == null || !nur(i)) { offen = false; return; }
      d += `${offen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      offen = true;
    });
    return d;
  }
  // Band zwischen unten/oben, in zusammenhängenden Abschnitten
  function bandPfad(unten, oben, x, y) {
    let d = '', seg = [];
    const schliessen = () => {
      if (seg.length > 1) {
        d += 'M' + seg.map((i) => `${x(i).toFixed(1)},${y(oben[i]).toFixed(1)}`).join('L');
        d += 'L' + seg.slice().reverse().map((i) => `${x(i).toFixed(1)},${y(unten[i]).toFixed(1)}`).join('L') + 'Z';
      }
      seg = [];
    };
    unten.forEach((u, i) => (u != null && oben[i] != null ? seg.push(i) : schliessen()));
    schliessen();
    return d;
  }

  // ---------- Risikozeilen: Stufe 0 (nichts) bis 3 (rot) je Stunde ----------
  const RK = HZ.config.risiko;
  const stufeRR = (v) => (v == null ? null : RK.rrStufen.filter((g) => v >= g).length);
  function stufeKonv(c, i, regeln) {
    if (!c || c.cape_p90 == null || c.cape_p90[i] == null) return null;
    const p50 = c.cape_p50[i] || 0, p90 = c.cape_p90[i] || 0, rr90 = (c.tp_p90 && c.tp_p90[i]) || 0;
    let s = 0;
    regeln.forEach((g, k) => {
      if ((g.cape50 == null || p50 >= g.cape50) && (g.cape90 == null || p90 >= g.cape90) && rr90 >= g.rr90) s = k + 1;
    });
    return s;
  }
  // Blöcke mit Überschrift (RISIKO_TITEL): 0 = Regen am Ort, 1 = Regen im Umkreis, 2 = Gewitter/Hagel am Ort (C-LAEF)
  const RISIKO_TITEL = ['Regenrisiko am Ort', 'Regenrisiko im Umkreis', 'Gewitter- und Hagelrisiko am Ort (C-LAEF)'];
  function risikoZeilen(d) {
    const c = d.claef;
    const rr = (m) => d.zeiten.map((_, i) => stufeRR(m && m.rr ? m.rr[i] : null));
    return [
      { gruppe: 0, name: 'ICON-D2', s: rr(d.icon) },
      { gruppe: 0, name: 'AROME', s: rr(d.arome) },
      { gruppe: 0, name: 'ECMWF', s: rr(d.ecmwf) },
      {
        gruppe: 0, name: 'C-LAEF', s: d.zeiten.map((_, i) => {
          if (!c || !c.tp_p90 || c.tp_p90[i] == null) return null;
          const p50 = c.tp_p50[i] || 0, p90 = c.tp_p90[i] || 0;
          return Math.max(stufeRR(p50), stufeRR(p90) - 1, p90 >= RK.rrStufen[0] ? 1 : 0);
        }),
      },
      { gruppe: 1, name: 'bis 30 km', s: d.zeiten.map((_, i) => stufeRR(d.umkreis ? d.umkreis[i] : null)) },
      {
        gruppe: 1, name: 'Zugbahn', s: d.zeiten.map((_, i) => {
          const z = d.stromauf && d.stromauf[i];
          return z ? RK.wahrscheinlichkeitStufen.filter((g) => z.p >= g).length : null;
        }),
      },
      { gruppe: 2, name: 'Gewitter', s: d.zeiten.map((_, i) => stufeKonv(c, i, RK.gewitter)) },
      { gruppe: 2, name: 'Hagel', s: d.zeiten.map((_, i) => stufeKonv(c, i, RK.hagel)) },
    ];
  }

  function zeichne(container, daten, r, bereiche, tooltipEl, gelb = []) {
    const n = daten.zeiten.length;
    const B = L + n * PX + R;
    const x = (i) => L + (i + 0.5) * PX;
    const spalte = (i) => L + i * PX;

    container.innerHTML = '';
    const svg = el('svg', { viewBox: `0 0 ${B} ${Y.gesamt}`, width: B, height: Y.gesamt, class: 'meteogramm' }, container);

    // Muster für die Schraffur
    const defs = el('defs', {}, svg);
    const pat = el('pattern', { id: 'schraffur', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 8, height: 8, fill: FARBE.fenster, 'fill-opacity': 0.04 }, pat);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: FARBE.fenster, 'stroke-width': 3, 'stroke-opacity': 0.18 }, pat);
    const patG = el('pattern', { id: 'schraffur-gelb', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 8, height: 8, fill: FARBE.kuehl, 'fill-opacity': 0.04 }, patG);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: FARBE.kuehl, 'stroke-width': 3, 'stroke-opacity': 0.18 }, patG);

    // --- Hintergrund: Sonne / Tag / Nacht hinter Wolken und Niederschlag, Temperatur nur leicht Tag/Nacht
    const hg = el('g', {}, svg);
    const sonneY = Y.wolken, sonneH = Y.rr + Y.rrH - Y.wolken;
    for (let i = 0; i < n; i++) {
      const tag = daten.istTag[i] === 1;
      const s = r.sonne[i] || 0;
      const attrs = { x: spalte(i), width: PX + 0.3 };
      el('rect', { ...attrs, y: Y.temp, height: Y.tempH, fill: tag ? '#fff' : FARBE.tempNacht }, hg);
      el('rect', { ...attrs, y: sonneY, height: sonneH, fill: tag ? FARBE.tag : FARBE.nacht }, hg);
      if (tag && s > 0.02) el('rect', { ...attrs, y: sonneY, height: sonneH, fill: FARBE.sonne, 'fill-opacity': (0.15 + 0.75 * s).toFixed(2) }, hg);
    }

    // --- Wolken in drei Höhen
    const wg = el('g', {}, svg);
    const zeileH = Y.wolkenH / 3;
    ['hoch', 'mittel', 'tief'].forEach((k, z) => {
      for (let i = 0; i < n; i++) {
        const v = r[k][i];
        if (v == null || v < 5) continue;
        el('rect', {
          x: spalte(i), y: Y.wolken + z * zeileH + 1, width: PX + 0.3, height: zeileH - 2,
          fill: FARBE.wolke, 'fill-opacity': (0.1 + 0.8 * v / 100).toFixed(2),
        }, wg);
      }
      text(svg, L - 4, Y.wolken + z * zeileH + zeileH / 2 + 4, k, { 'text-anchor': 'end', 'font-size': 9 });
    });

    // --- Tagestrenner und Beschriftung
    const tagStarts = [];
    for (let i = 0; i < n; i++) if (teile(daten.zeiten[i]).stunde === 0) tagStarts.push(i);
    for (const i of tagStarts) {
      el('line', { x1: spalte(i), x2: spalte(i), y1: Y.tage, y2: Y.achse, stroke: '#868e96', 'stroke-width': 1 }, svg);
    }
    const grenzen = [0, ...tagStarts.filter((i) => i > 0), n];
    for (let k = 0; k < grenzen.length - 1; k++) {
      const a = grenzen[k], b = grenzen[k + 1];
      if ((b - a) * PX < 50) continue;
      text(svg, (spalte(a) + spalte(b)) / 2, Y.tage + 16, tagLabel(daten.zeiten[a]), { 'text-anchor': 'middle', 'font-weight': 600, 'font-size': 12 });
    }
    for (let i = 0; i < n; i++) {
      const h = teile(daten.zeiten[i]).stunde;
      if (h % 6 === 0 && h !== 0) {
        el('line', { x1: spalte(i), x2: spalte(i), y1: Y.temp, y2: Y.rr + Y.rrH, stroke: FARBE.gitter, 'stroke-dasharray': '2,3' }, svg);
        text(svg, spalte(i), Y.achse + 12, String(h).padStart(2, '0'), { 'text-anchor': 'middle', 'font-size': 9 });
      }
    }

    // --- Temperatur
    const tWerte = [...r.t, ...r.tMin, ...r.tMax].filter((v) => v != null);
    let tLo = Math.floor(Math.min(...tWerte) - 1), tHi = Math.ceil(Math.max(...tWerte) + 1);
    if (tHi - tLo < 8) { const m = (tHi + tLo) / 2; tLo = Math.floor(m - 4); tHi = Math.ceil(m + 4); }
    const yT = (v) => Y.temp + Y.tempH - ((v - tLo) / (tHi - tLo)) * Y.tempH;
    const schritt = tHi - tLo > 24 ? 5 : tHi - tLo > 12 ? 4 : 2;
    for (let v = Math.ceil(tLo / schritt) * schritt; v <= tHi; v += schritt) {
      el('line', { x1: L, x2: B - R, y1: yT(v), y2: yT(v), stroke: v === 0 ? '#74c0fc' : FARBE.gitter, 'stroke-width': v === 0 ? 1.2 : 0.7 }, svg);
      text(svg, L - 4, yT(v) + 4, `${v}°`, { 'text-anchor': 'end' });
    }
    el('path', { d: bandPfad(r.tMin, r.tMax, x, yT), fill: FARBE.tBand, 'fill-opacity': 0.75 }, svg);

    // --- Niederschlag
    const rrMaxWert = Math.max(2, ...r.rrMax.filter((v) => v != null), ...r.rr.filter((v) => v != null));
    const rrHi = Math.ceil(rrMaxWert);
    const yR = (v) => Y.rr + Y.rrH - (Math.min(v, rrHi) / rrHi) * Y.rrH;
    for (const v of [0, rrHi / 2, rrHi]) {
      el('line', { x1: L, x2: B - R, y1: yR(v), y2: yR(v), stroke: FARBE.gitter, 'stroke-width': 0.7 }, svg);
      text(svg, L - 4, yR(v) + 4, `${+v.toFixed(1)}`, { 'text-anchor': 'end' });
    }
    text(svg, 4, Y.rr + 24, 'mm/h', { 'font-size': 9 });
    for (let i = 0; i < n; i++) {
      const lo = r.rrMin[i], hi = r.rrMax[i];
      const v = r.rr[i];
      const sn = Math.min(v || 0, r.schnee[i] || 0);
      const schneeAnteil = v > 0 ? sn / v : (r.t[i] != null && r.t[i] < 0.5 ? 1 : 0);
      if (hi != null && hi >= 0.05) {
        el('rect', { x: spalte(i) + 0.5, width: PX - 1, y: yR(hi), height: Math.max(1, yR(lo || 0) - yR(hi)), fill: schneeAnteil > 0.5 ? FARBE.schneeBand : FARBE.rrBand }, svg);
      }
      if (v != null && v >= 0.05) {
        const op = r.quelle[i] === 'arome' ? 1 : 0.55;
        const regen = v - sn;
        if (regen > 0.005) el('rect', { x: spalte(i) + 1.5, width: PX - 3, y: yR(regen), height: yR(0) - yR(regen), fill: FARBE.rr, 'fill-opacity': op }, svg);
        if (sn > 0.005) el('rect', { x: spalte(i) + 1.5, width: PX - 3, y: yR(v), height: yR(regen) - yR(v), fill: FARBE.schnee, 'fill-opacity': op }, svg);
      }
    }

    // --- Heuernte-Fenster (grün) und trockene, aber zu kühle Phasen (gelb)
    const schraffiere = (liste, muster, farbe) => {
      for (const b of liste) {
        el('rect', {
          x: spalte(b.i0), width: (b.i1 - b.i0) * PX, y: Y.temp, height: Y.rr + Y.rrH - Y.temp,
          fill: `url(#${muster})`, stroke: farbe, 'stroke-width': 1.2, 'stroke-opacity': 0.8, rx: 2,
        }, svg);
      }
    };
    schraffiere(gelb, 'schraffur-gelb', FARBE.kuehl);
    schraffiere(bereiche, 'schraffur', FARBE.fenster);

    // --- Risikozeilen (Regen je Modell, Umkreis, Gewitter/Hagel aus C-LAEF)
    const zeilen = risikoZeilen(daten);
    const ZH = Y.risikoZeile;
    const zeileY = (k) => Y.risiko + 6 + k * ZH + (zeilen[k].gruppe + 1) * Y.risikoTitel;
    const risikoEnde = zeileY(zeilen.length - 1) + ZH;
    // Blöcke je Gruppe: [erste Zeile, Anzahl]
    const bloecke = [];
    zeilen.forEach((z, k) => { if (!k || z.gruppe !== zeilen[k - 1].gruppe) bloecke.push([k, 0]); bloecke[bloecke.length - 1][1]++; });
    zeilen.forEach((z, k) => {
      const y0 = zeileY(k);
      for (let i = 0; i < n; i++) {
        const st = z.s[i];
        if (st == null) el('rect', { x: spalte(i), y: y0, width: PX + 0.3, height: ZH, fill: '#f1f3f5' }, svg);
        else el('rect', { x: spalte(i), y: y0 + 1, width: PX + 0.3, height: ZH - 2, fill: st > 0 ? RK.farben[st - 1] : RK.gruen }, svg);
      }
      if (k > 0 && z.gruppe === zeilen[k - 1].gruppe) el('line', { x1: L, x2: B - R, y1: y0, y2: y0, stroke: FARBE.gitter, 'stroke-width': 0.7 }, svg);
      text(svg, L - 4, y0 + ZH / 2 + 3, z.name, { 'text-anchor': 'end', 'font-size': 8.5 });
      if (z.s.every((v) => v == null)) text(svg, L + 6, y0 + ZH / 2 + 3, 'keine Daten', { 'font-size': 9, fill: '#868e96' });
    });
    for (const [k0] of bloecke) {
      const yT = zeileY(k0) - 4;
      const t = text(svg, L, yT, RISIKO_TITEL[zeilen[k0].gruppe], { 'font-size': 9.5, 'font-weight': 700, fill: FARBE.text });
      // heller Hintergrund, damit die Tageslinien die Überschrift nicht durchkreuzen
      try { const bb = t.getBBox(); el('rect', { x: bb.x - 2, y: bb.y - 1, width: bb.width + 4, height: bb.height + 2, fill: '#fff' }, svg); svg.appendChild(t); } catch (e) { /* ohne Layout */ }
    }
    for (let i = 0; i < n; i++) {
      const h = teile(daten.zeiten[i]).stunde;
      if (h % 6 === 0 && h !== 0) {
        for (const [k0, m] of bloecke) {
          el('line', { x1: spalte(i), x2: spalte(i), y1: zeileY(k0), y2: zeileY(k0) + m * ZH, stroke: FARBE.gitter, 'stroke-dasharray': '2,3' }, svg);
        }
      }
    }

    // --- relative Luftfeuchte (rechte Achse, 0–100 %)
    const yF = (v) => Y.temp + Y.tempH - (v / 100) * Y.tempH;
    for (const v of [0, 50, 100]) text(svg, B - R + 4, yF(v) + 4, `${v}%`, { fill: FARBE.rf, 'font-size': 10 });
    el('path', { d: linienPfad(r.rf, x, yF), fill: 'none', stroke: FARBE.rf, 'stroke-width': 1.4, 'stroke-opacity': 0.9 }, svg);

    // --- Temperaturlinie obenauf
    el('path', { d: linienPfad(r.t, x, yT, (i) => r.quelle[i] === 'arome'), fill: 'none', stroke: FARBE.temp, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, svg);
    el('path', { d: linienPfad(r.t, x, yT, (i) => r.quelle[i] !== 'arome' || r.quelle[i + 1] !== 'arome'), fill: 'none', stroke: FARBE.temp, 'stroke-width': 2, 'stroke-dasharray': '5,3' }, svg);

    // Übergang AROME -> Ersatzmodell markieren
    const ende = r.quelle.findIndex((q, i) => i > 0 && q !== 'arome' && r.quelle[i - 1] === 'arome');
    if (ende > 0) {
      el('line', { x1: x(ende), x2: x(ende), y1: Y.temp, y2: Y.rr + Y.rrH, stroke: '#212529', 'stroke-dasharray': '1,3' }, svg);
      text(svg, x(ende) + 4, Y.temp + 12, `ab hier ${r.quelle[ende] === 'icon' ? 'ICON-D2' : 'ECMWF'}`, { 'font-size': 10 });
    }

    // Panelrahmen
    for (const [y0, h] of [[Y.wolken, Y.wolkenH], [Y.temp, Y.tempH], [Y.rr, Y.rrH], ...bloecke.map(([k0, m]) => [zeileY(k0), m * ZH])]) {
      el('rect', { x: L, y: y0, width: n * PX, height: h, fill: 'none', stroke: '#adb5bd' }, svg);
    }

    // --- Tooltip
    const cursor = el('line', { y1: Y.temp, y2: risikoEnde, stroke: '#212529', 'stroke-width': 1, visibility: 'hidden' }, svg);
    const fang = el('rect', { x: L, y: 0, width: n * PX, height: Y.gesamt, fill: 'transparent' }, svg);
    const f1 = (v, e = '') => (v == null ? '–' : `${(+v).toFixed(1).replace('.', ',')}${e}`);
    const STUFE = ['–', 'gering', 'mittel', 'hoch'];
    const himmel = (g) => ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(g / 45) % 8];
    const c = daten.claef;
    const risikoText = (i) => {
      const z = Object.fromEntries(zeilen.map((x) => [x.name, x.s[i]]));
      const st = (v) => (v == null ? 'k. A.' : STUFE[v]);
      return `Umkreis (30 km): ${daten.umkreis && daten.umkreis[i] != null ? 'bis ' + f1(daten.umkreis[i], ' mm') : 'k. A.'}<br>`
        + (daten.stromauf && daten.stromauf[i] ? (() => {
          const w = daten.stromauf[i];
          return `Zugbahn: ${Math.round(w.p * 100)} % Regen <span class="klein">(`
            + (w.ganz ? `Höhenwind schwach, ganzer Umkreis)` : `Höhenwind aus ${himmel(w.dir)}, ${w.spd} km/h)`) + '</span><br>';
        })() : '')
        + `Gewitter: ${st(z.Gewitter)} · Hagel: ${st(z.Hagel)}`
        + (c && c.cape_p90 && c.cape_p90[i] != null ? ` <span class="klein">(CAPE ${Math.round(c.cape_p50[i] || 0)}–${Math.round(c.cape_p90[i] || 0)} J/kg)</span>` : '')
        + '<br>';
    };
    const zeige = (ev) => {
      const box = svg.getBoundingClientRect();
      const sx = (ev.clientX - box.left) * (B / box.width);
      const i = Math.max(0, Math.min(n - 1, Math.floor((sx - L) / PX)));
      cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i));
      cursor.setAttribute('visibility', 'visible');
      const quelle = { arome: 'AROME', icon: 'ICON-D2', ecmwf: 'ECMWF' }[r.quelle[i]];
      tooltipEl.innerHTML = `<strong>${zeitLabel(daten.zeiten[i])}</strong><br>`
        + `Temperatur: ${f1(r.t[i], ' °C')} <span class="klein">(${f1(r.tMin[i])} bis ${f1(r.tMax[i])})</span><br>`
        + `Luftfeuchte: ${r.rf[i] == null ? '–' : Math.round(r.rf[i]) + ' %'}<br>`
        + `Niederschlag: ${f1(r.rr[i], ' mm')}${r.schnee[i] > 0.05 ? `, davon Schnee ${f1(r.schnee[i], ' mm')}` : ''} <span class="klein">(${f1(r.rrMin[i])} bis ${f1(r.rrMax[i])})</span><br>`
        + `Sonne: ${r.sonne[i] == null ? '–' : Math.round(r.sonne[i] * 60) + ' min'}<br>`
        + `Wolken h/m/t: ${[r.hoch[i], r.mittel[i], r.tief[i]].map((v) => (v == null ? '–' : Math.round(v))).join(' / ')} %<br>`
        + risikoText(i)
        + `<span class="klein">Hauptmodell: ${quelle}</span>`;
      tooltipEl.hidden = false;
      const wrap = tooltipEl.parentElement.getBoundingClientRect();
      const tw = tooltipEl.offsetWidth;
      let left = ev.clientX - wrap.left + 14;
      if (left + tw > wrap.width) left = ev.clientX - wrap.left - tw - 14;
      // nie über den Kartenrand hinaus (sonst wird die Seite am Handy seitlich verschiebbar)
      tooltipEl.style.left = `${Math.max(0, Math.min(left, wrap.width - tw))}px`;
      tooltipEl.style.top = `${ev.clientY - wrap.top + 10}px`;
    };
    fang.addEventListener('pointermove', zeige);
    fang.addEventListener('pointerdown', zeige);
    fang.addEventListener('pointerleave', () => { tooltipEl.hidden = true; cursor.setAttribute('visibility', 'hidden'); });
  }

  return { zeichne };
})();
