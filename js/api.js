// Datenabfragen: Ortssuche, Open-Meteo (ICON-D2, ECMWF IFS), GeoSphere (AROME, C-LAEF)
HZ.api = (() => {
  const C = HZ.config;
  const { STUNDE, vollStunde } = HZ.zeit;

  async function holeJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status} bei ${new URL(url).host}`);
    return r.json();
  }

  // ---------- Ortssuche ----------
  async function sucheOrt(text) {
    const q = text.trim();
    if (!q) return [];
    const plz = /^\d{4}\b/.test(q);
    let treffer = [];
    if (!plz) {
      const u = `${C.api.geocoding}?name=${encodeURIComponent(q)}&count=8&language=de&format=json`;
      const d = await holeJson(u);
      treffer = (d.results || [])
        .filter((x) => ['AT', 'DE', 'IT', 'SI', 'CH', 'CZ', 'SK', 'HU', 'LI'].includes(x.country_code))
        .sort((a, b) => (b.country_code === 'AT') - (a.country_code === 'AT'))
        .map((x) => ({
          name: x.name,
          zusatz: [x.admin2, x.admin1, x.country_code !== 'AT' ? x.country : null].filter(Boolean).join(', '),
          lat: x.latitude, lon: x.longitude, hoehe: x.elevation,
          bundesland: x.country_code === 'AT' ? x.admin1 : null,
        }));
    }
    if (plz || treffer.length === 0) {
      const u = `${C.api.nominatim}?q=${encodeURIComponent(q)}&countrycodes=at&format=jsonv2&addressdetails=1&limit=8&accept-language=de`;
      const d = await holeJson(u);
      treffer = d.map((x) => {
        const a = x.address || {};
        const ort = a.village || a.town || a.city || a.municipality || a.hamlet || x.name;
        return {
          name: a.postcode && plz ? `${a.postcode} ${ort}` : (ort || x.name),
          zusatz: [a.county, a.state].filter(Boolean).join(', '),
          lat: parseFloat(x.lat), lon: parseFloat(x.lon), hoehe: null,
          bundesland: a.state || null,
        };
      });
    }
    return treffer;
  }

  // Bundesland zu einer Koordinate (für GPS-Standorte), über Nominatim
  async function bundesland(lat, lon) {
    const d = await holeJson(`${C.api.nominatim.replace('/search', '/reverse')}?lat=${lat}&lon=${lon}&zoom=5&format=jsonv2&addressdetails=1&accept-language=de`);
    const a = (d && d.address) || {};
    return a.country_code === 'at' ? a.state || null : null;
  }

  // ---------- Hilfen ----------
  // Falls eine Reihe aufsummiert geliefert wird, in Stundenwerte umrechnen
  function stundenwerte(reihe) {
    const w = reihe.filter((v) => v != null);
    let steigend = w.length > 3;
    for (let i = 1; i < w.length && steigend; i++) if (w[i] < w[i - 1] - 1e-6) steigend = false;
    if (!steigend || w[w.length - 1] < 1) return reihe;
    let vorher = null;
    return reihe.map((v) => {
      if (v == null) return null;
      const d = vorher == null ? v : Math.max(0, v - vorher);
      vorher = v;
      return d;
    });
  }

  function aufRaster(zeiten, quellZeiten, werte) {
    const idx = new Map(quellZeiten.map((t, i) => [t, i]));
    return zeiten.map((t) => {
      const i = idx.get(t);
      return i == null || werte[i] == null ? null : werte[i];
    });
  }

  // ---------- Open-Meteo ----------
  const OM_VARS = 'temperature_2m,relative_humidity_2m,precipitation,rain,showers,cloud_cover_low,cloud_cover_mid,cloud_cover_high,sunshine_duration,is_day'
    + ',et0_fao_evapotranspiration,cape,wind_gusts_10m';
  async function holeOpenMeteo(lat, lon, testDatum) {
    let u;
    if (testDatum) {
      // Testmodus: archivierte Vorhersagen (Historical Forecast API), inkl. AROME
      // einen Tag früher beginnen, damit der Vorregen bekannt ist
      const von = new Date(Date.parse(testDatum) - 86400e3).toISOString().slice(0, 10);
      const bis = new Date(Date.parse(testDatum) + C.prognoseTage * 86400e3).toISOString().slice(0, 10);
      u = `${C.api.openMeteoArchiv}?latitude=${lat}&longitude=${lon}&hourly=${OM_VARS}`
        + `&models=icon_d2,ecmwf_ifs,geosphere_arome_austria&start_date=${von}&end_date=${bis}&timezone=GMT&timeformat=unixtime`;
    } else {
      u = `${C.api.openMeteo}?latitude=${lat}&longitude=${lon}&hourly=${OM_VARS}`
        + `&models=icon_d2,ecmwf_ifs&past_days=1&forecast_days=${C.prognoseTage + 1}&timezone=GMT&timeformat=unixtime`;
    }
    const d = await holeJson(u);
    if (d.error) throw new Error(d.reason);
    return d;
  }

  // ---------- GeoSphere ----------
  async function holeGeosphere(dataset, params, lat, lon) {
    const u = `${C.api.geosphere}/${dataset}?lat_lon=${lat.toFixed(4)},${lon.toFixed(4)}`
      + `&parameters=${params.join(',')}&output_format=geojson`;
    const d = await holeJson(u);
    const p = d.features[0].properties.parameters;
    const zeiten = d.timestamps.map((s) => Date.parse(s));
    const out = { zeiten, referenz: d.reference_time };
    for (const k of params) out[k] = p[k] ? p[k].data : zeiten.map(() => null);
    return out;
  }

  // ---------- Umkreis (30 km): Niederschlag an 21 Punkten, Maximum je Stunde ----------
  function umkreisPunkte(lat, lon) {
    const pts = [[lat, lon]];
    for (const [km, n] of C.risiko.umkreisRinge) {
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n;
        pts.push([lat + (km / 111.2) * Math.cos(a), lon + (km / (111.2 * Math.cos((lat * Math.PI) / 180))) * Math.sin(a)]);
      }
    }
    return pts;
  }
  // Niederschlag an allen Punkten (je Modell) + 700-hPa-Wind am Ort.
  // Ergebnis: max je Stunde (30 km) und Regenwahrscheinlichkeit stromaufwärts (Kegel um die Herkunftsrichtung)
  async function holeUmkreis(lat, lon, testDatum, mitArome = true) {
    const pts = umkreisPunkte(lat, lon);
    const la = pts.map((p) => p[0].toFixed(3)).join(','), lo = pts.map((p) => p[1].toFixed(3)).join(',');
    const vars = 'precipitation';
    const u = testDatum
      ? `${C.api.openMeteoArchiv}?latitude=${la}&longitude=${lo}&hourly=${vars}&models=icon_d2,ecmwf_ifs,geosphere_arome_austria`
        + `&start_date=${testDatum}&end_date=${new Date(Date.parse(testDatum) + C.prognoseTage * 86400e3).toISOString().slice(0, 10)}&timezone=GMT&timeformat=unixtime`
      : `${C.api.openMeteo}?latitude=${la}&longitude=${lo}&hourly=${vars}&models=icon_d2,ecmwf_ifs`
        + `&forecast_days=${C.prognoseTage + 1}&timezone=GMT&timeformat=unixtime`;
    const max = new Map();
    const reihen = []; // { punkt, werte: Map(t -> mm) } je Punkt und Modell
    const wind = new Map(); // t -> [u, v, n] (Vektorsumme über die Modelle, Herkunftsrichtung)
    const merke = (t, v) => { if (v != null && v > (max.get(t) ?? -1)) max.set(t, v); };
    // 700-hPa-Wind am Ort: ICON-D2 und ECMWF IFS 0,25° (ecmwf_ifs liefert keine Druckflächen)
    const wu = u.replace(/latitude=[^&]*&longitude=[^&]*/, `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`)
      .replace(/hourly=[^&]*/, 'hourly=wind_speed_700hPa,wind_direction_700hPa').replace(/models=[^&]*/, 'models=icon_d2,ecmwf_ifs025');
    const [om, arome, wj] = await Promise.allSettled([
      holeJson(u),
      testDatum || !mitArome ? Promise.reject(new Error(testDatum ? 'Testmodus' : 'außerhalb AROME'))
        : holeJson(`${C.api.geosphere}/${C.api.aromeDataset}?${pts.map((p) => `lat_lon=${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('&')}&parameters=tp&output_format=geojson`),
      holeJson(wu),
    ]);
    if (om.status === 'fulfilled') {
      [].concat(om.value).forEach((ort, punkt) => {
        const h = ort.hourly || {};
        const zeit = (i) => h.time[i] * 1000;
        for (const [k, reihe] of Object.entries(h)) {
          if (k.startsWith('precipitation')) {
            const m = new Map();
            reihe.forEach((v, i) => { merke(zeit(i), v); if (v != null) m.set(zeit(i), v); });
            if (m.size) reihen.push({ punkt, werte: m });
          }
        }
      });
    }
    if (wj.status === 'fulfilled') {
      const h = wj.value.hourly || {};
      for (const [k, reihe] of Object.entries(h)) {
        if (!k.startsWith('wind_direction_700hPa')) continue;
        const sp = h[k.replace('direction', 'speed')];
        if (!sp) continue;
        reihe.forEach((d, i) => {
          if (d == null || sp[i] == null) return;
          const t = h.time[i] * 1000, a = (d * Math.PI) / 180, w = wind.get(t) || [0, 0, 0];
          wind.set(t, [w[0] + sp[i] * Math.sin(a), w[1] + sp[i] * Math.cos(a), w[2] + 1]);
        });
      }
    }
    if (arome.status === 'fulfilled') {
      const zeiten = arome.value.timestamps.map((s) => Date.parse(s));
      arome.value.features.forEach((f, punkt) => {
        const m = new Map();
        stundenwerte(f.properties.parameters.tp.data).forEach((v, i) => { merke(zeiten[i], v); if (v != null) m.set(zeiten[i], v); });
        if (m.size) reihen.push({ punkt, werte: m });
      });
    }
    if (!max.size) throw new Error('keine Daten');

    // Richtung (von Norden im Uhrzeigersinn) jedes Punkts vom Ort aus; Punkt 0 ist der Ort selbst
    const richtung = [null];
    for (const [, n] of C.risiko.umkreisRinge) for (let k = 0; k < n; k++) richtung.push((360 * k) / n);
    const abstand = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
    const stromauf = new Map();
    for (const [t, [su, sv, n]] of wind) {
      const spd = Math.hypot(su, sv) / n;
      const dir = ((Math.atan2(su, sv) * 180) / Math.PI + 360) % 360;
      const ganz = spd < C.risiko.windSchwach;
      const imKegel = (p) => p > 0 && (ganz || abstand(richtung[p], dir) <= C.risiko.kegelGrad);
      let ja = 0, alle = 0;
      for (const r of reihen) {
        if (!imKegel(r.punkt)) continue;
        const v = r.werte.get(t);
        if (v == null) continue;
        alle++;
        if (v >= C.risiko.rrStufen[0]) ja++;
      }
      if (alle) stromauf.set(t, { p: ja / alle, ja, alle, dir: Math.round(dir), spd: Math.round(spd), ganz });
    }
    return { max, stromauf, punkte: pts.length };
  }

  // INCA-Analyse (Radar + Stationen): stündlicher Niederschlag der 24 h vor Prognosebeginn
  async function holeIncaVorregen(lat, lon, start) {
    const iso = (t) => new Date(t).toISOString().slice(0, 16);
    const u = `${C.api.geosphereAnalyse}/${C.api.incaDataset}?lat_lon=${lat.toFixed(4)},${lon.toFixed(4)}`
      + `&parameters=RR&start=${iso(start - 25 * STUNDE)}&end=${iso(start)}&output_format=geojson`;
    const d = await holeJson(u);
    const werte = d.features[0].properties.parameters.RR.data;
    const m = new Map();
    d.timestamps.forEach((s, i) => { if (werte[i] != null) m.set(Date.parse(s), werte[i]); });
    return m;
  }

  // ---------- alles zusammen ----------
  // testDatum (JJJJ-MM-TT): statt aktueller Prognose archivierte Vorhersagen ab diesem Tag
  async function holePrognose(lat, lon, testDatum = null, gebiet = { arome: true }) {
    const key = `hz5:${lat.toFixed(3)},${lon.toFixed(3)},${testDatum || 'live'}`;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && Date.now() - c.geholt < C.cacheMinuten * 60e3) return c;
    } catch (e) { /* egal */ }

    const leer = Promise.reject(new Error('im Testmodus nicht verfügbar'));
    leer.catch(() => {});
    const ausserhalb = Promise.reject(new Error('Ort außerhalb des AROME-Gebiets'));
    ausserhalb.catch(() => {});
    const ohneGeo = testDatum ? leer : !gebiet.arome ? ausserhalb : null;
    const start = testDatum ? Date.parse(testDatum) : vollStunde(Date.now());
    const [om, arome, claef, inca, umkreis] = await Promise.allSettled([
      holeOpenMeteo(lat, lon, testDatum),
      ohneGeo || holeGeosphere(C.api.aromeDataset, ['2t', '2r', 'tp', 'sf', 'sund', 'tcc', 'cape', '10fg'], lat, lon),
      ohneGeo || holeGeosphere(C.api.claefDataset, ['2t_p10', '2t_p50', '2t_p90', 'tp_p10', 'tp_p50', 'tp_p90', 'sf_p50', 'sund_p50', 'cape_p50', 'cape_p90', '10fg_p90'], lat, lon),
      holeIncaVorregen(lat, lon, start),
      holeUmkreis(lat, lon, testDatum, gebiet.arome),
    ]);
    if (om.status !== 'fulfilled') throw new Error('Open-Meteo nicht erreichbar: ' + om.reason.message);

    const h = om.value.hourly;
    const omZeiten = h.time.map((s) => s * 1000);
    const ende = start + C.prognoseTage * 24 * STUNDE;
    const zeiten = omZeiten.filter((t) => t >= start && t < ende);
    const om_ = (name) => aufRaster(zeiten, omZeiten, h[name] || []);

    // Open-Meteo-Modell: Schnee = Niederschlag − Regen − Schauer (in mm Wasser)
    const omModell = (m) => {
      const rr = om_(`precipitation_${m}`), regen = om_(`rain_${m}`), sch = om_(`showers_${m}`);
      return {
        t: om_(`temperature_2m_${m}`), rf: om_(`relative_humidity_2m_${m}`), rr,
        schnee: rr.map((v, i) => (v == null ? null : Math.max(0, v - (regen[i] || 0) - (sch[i] || 0)))),
        sonne: om_(`sunshine_duration_${m}`),
        tief: om_(`cloud_cover_low_${m}`), mittel: om_(`cloud_cover_mid_${m}`), hoch: om_(`cloud_cover_high_${m}`),
        et0: om_(`et0_fao_evapotranspiration_${m}`), cape: om_(`cape_${m}`),
        boeen: om_(`wind_gusts_10m_${m}`), // km/h
      };
    };

    // Vorregen: Niederschlagssumme der 24 Stunden vor Prognosebeginn.
    // Zuerst INCA-Analyse (Radar + Stationen); fehlende Stunden aus ICON-D2, sonst ECMWF.
    const incaWerte = inca.status === 'fulfilled' ? inca.value : new Map();
    const omIdx = new Map(omZeiten.map((t, i) => [t, i]));
    let vorregen24 = 0, ausInca = 0, ausModell = 0;
    for (let t = start - 24 * STUNDE; t < start; t += STUNDE) {
      if (incaWerte.has(t)) { vorregen24 += incaWerte.get(t); ausInca++; continue; }
      const i = omIdx.get(t);
      const v = i == null ? null : (h.precipitation_icon_d2 || [])[i] ?? (h.precipitation_ecmwf_ifs || [])[i];
      if (v != null) { vorregen24 += v; ausModell++; }
    }
    if (!ausInca && !ausModell) vorregen24 = null;
    const vorregenQuelle = ausInca === 24 ? 'INCA-Analyse'
      : ausInca ? `INCA-Analyse, ${ausModell} h aus ICON-D2/ECMWF` : 'ICON-D2/ECMWF, INCA nicht verfügbar';

    const daten = {
      geholt: Date.now(),
      testDatum,
      zeiten,
      vorregen24,
      vorregenQuelle,
      istTag: om_('is_day_ecmwf_ifs').map((v, i) => v ?? om_('is_day_icon_d2')[i]),
      icon: omModell('icon_d2'),
      ecmwf: omModell('ecmwf_ifs'),
      arome: null, claef: null, fehler: [],
    };

    if (testDatum) {
      const a = omModell('geosphere_arome_austria');
      if (a.t.some((v) => v != null)) daten.arome = { referenz: null, ...a };
      else daten.fehler.push('AROME für diesen Zeitraum nicht verfügbar');
    } else if (arome.status === 'fulfilled') {
      const a = arome.value;
      const r = (k) => aufRaster(zeiten, a.zeiten, a[k]);
      daten.arome = {
        referenz: a.referenz,
        t: r('2t'), rf: r('2r'),
        rr: aufRaster(zeiten, a.zeiten, stundenwerte(a.tp)),
        schnee: aufRaster(zeiten, a.zeiten, stundenwerte(a.sf)),
        sonne: r('sund'), wolken: r('tcc'),
        cape: r('cape'),
        boeen: r('10fg').map((v) => (v == null ? null : v * 3.6)), // m/s -> km/h
      };
    } else if (gebiet.arome) daten.fehler.push('AROME (GeoSphere) nicht verfügbar: ' + arome.reason.message);

    if (claef.status === 'fulfilled') {
      const c = claef.value;
      daten.claef = { referenz: c.referenz };
      for (const k of ['2t_p10', '2t_p50', '2t_p90', 'sund_p50', 'cape_p50', 'cape_p90', '10fg_p90']) daten.claef[k] = aufRaster(zeiten, c.zeiten, c[k]);
      for (const k of ['tp_p10', 'tp_p50', 'tp_p90', 'sf_p50']) daten.claef[k] = aufRaster(zeiten, c.zeiten, stundenwerte(c[k]));
    } else if (!testDatum && gebiet.arome) daten.fehler.push('C-LAEF (GeoSphere) nicht verfügbar: ' + claef.reason.message);

    if (umkreis.status === 'fulfilled') {
      daten.umkreis = zeiten.map((t) => umkreis.value.max.get(t) ?? null);
      daten.stromauf = zeiten.map((t) => umkreis.value.stromauf.get(t) ?? null);
    } else daten.fehler.push('Niederschlag im Umkreis nicht verfügbar: ' + umkreis.reason.message);

    try { sessionStorage.setItem(key, JSON.stringify(daten)); } catch (e) { /* voll */ }
    return daten;
  }

  return { sucheOrt, bundesland, holePrognose, stundenwerte };
})();
