// "Vorsichtiger Blick in die Zukunft": Tage nach dem Meteogramm aus dem ECMWF-Ensemble (51 Läufe, bis ca. 15 Tage)
HZ.ausblick = (() => {
  const C = HZ.config;
  const A = {
    url: 'https://ensemble-api.open-meteo.com/v1/ensemble',
    tage: 15,
    regenMm: 0.5,          // ein Lauf zählt als "Regentag" ab 0,5 mm Tagessumme (darunter laut DWD unwesentlich)
    gruen: { regen: 15, tmax: 20 },  // grün: Regenwahrscheinlichkeit unter 15 % und Höchsttemperatur mind. 20 °C
    gelb: { regen: 30, tmax: 15 },   // gelb: bis 30 % und über 15 °C; sonst rot
  };
  const tagKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: C.zeitzone });
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const quantil = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };

  async function hole(lat, lon) {
    const key = `hz-ens1:${lat.toFixed(3)},${lon.toFixed(3)}`;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && Date.now() - c.geholt < 60 * 60e3) return c;
    } catch (e) { /* egal */ }
    const u = `${A.url}?latitude=${lat}&longitude=${lon}&daily=precipitation_sum,temperature_2m_max`
      + `&models=ecmwf_ifs025&forecast_days=${A.tage}&timezone=${encodeURIComponent(C.zeitzone)}`;
    const d = await fetch(u).then((r) => r.json());
    if (d.error) throw new Error(d.reason);
    const reihen = (name) => Object.keys(d.daily).filter((k) => k === name || k.startsWith(`${name}_member`)).map((k) => d.daily[k]);
    const rr = reihen('precipitation_sum'), tx = reihen('temperature_2m_max');
    const tage = d.daily.time.map((t, i) => {
      const r = rr.map((x) => x[i]).filter((v) => v != null);
      const t2 = tx.map((x) => x[i]).filter((v) => v != null);
      if (!r.length || !t2.length) return null;
      return {
        datum: t,
        regen: Math.round((100 * r.filter((v) => v >= A.regenMm).length) / r.length),
        mm: median(r),
        tmax: median(t2), tmin10: quantil(t2, 0.1), tmax90: quantil(t2, 0.9),
        laeufe: r.length,
      };
    }).filter(Boolean);
    const erg = { geholt: Date.now(), tage };
    try { sessionStorage.setItem(key, JSON.stringify(erg)); } catch (e) { /* egal */ }
    return erg;
  }

  function ampel(t) {
    if (t.regen < A.gruen.regen && t.tmax >= A.gruen.tmax) return 'gruen';
    if (t.regen <= A.gelb.regen && t.tmax > A.gelb.tmax) return 'gelb';
    return 'rot';
  }

  const f0 = (v) => String(Math.round(v));
  const f1 = (v) => String(+v.toFixed(1)).replace('.', ',');
  const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  let lauf = 0;
  async function aktualisiere(d, ort) {
    const box = document.getElementById('ausblick');
    const ziel = document.getElementById('ausblick-tage');
    const info = document.getElementById('ausblick-status');
    const nr = ++lauf;
    box.hidden = false;
    ziel.innerHTML = '';
    if (d.testDatum) { info.hidden = false; info.textContent = 'Im Testmodus nicht verfügbar (für das Ensemble gibt es kein Archiv).'; return; }
    info.hidden = false; info.textContent = 'ECMWF-Ensemble wird geladen …';
    try {
      const e = await hole(ort.lat, ort.lon);
      if (nr !== lauf) return;
      const letzter = tagKey(d.zeiten[d.zeiten.length - 1]);
      const tage = e.tage.filter((t) => t.datum > letzter);
      if (!tage.length) { info.textContent = 'Keine weiteren Tage im ECMWF-Ensemble verfügbar.'; return; }
      info.hidden = true;
      for (const t of tage) {
        const [j, m, tg] = t.datum.split('-').map(Number);
        const wt = WT[new Date(Date.UTC(j, m - 1, tg)).getUTCDay()];
        const a = ampel(t);
        const el = document.createElement('div');
        el.className = `ausblick-tag a-${a}`;
        el.title = `${t.laeufe} Ensemble-Läufe · Regenmenge Median ${f1(t.mm)} mm`;
        el.innerHTML = `<div class="at-datum">${wt} ${String(tg).padStart(2, '0')}.${String(m).padStart(2, '0')}.</div>`
          + `<div class="at-ampel"><span class="ampel ${a}"></span></div>`
          + `<div class="at-regen"><svg class="at-schirm" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 2.5c-5.3 0-9.6 3.9-10 9h20c-.4-5.1-4.7-9-10-9z" fill="currentColor"/><path d="M12 11.5v7.3a2.2 2.2 0 0 1-4.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 1v2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> ${t.regen} %</div>`
          + `<div class="at-temp"><span class="at-max">max.</span> ${f0(t.tmax)} °C</div>`;
        ziel.appendChild(el);
      }
    } catch (err) {
      if (nr !== lauf) return;
      console.error(err);
      info.hidden = false; info.textContent = `ECMWF-Ensemble derzeit nicht verfügbar (${err.message}).`;
    }
  }

  return { aktualisiere, A };
})();
