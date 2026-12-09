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
        };
      });
    }
    return treffer;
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
  async function holeOpenMeteo(lat, lon) {
    const vars = 'temperature_2m,precipitation,cloud_cover_low,cloud_cover_mid,cloud_cover_high,sunshine_duration,is_day';
    const u = `${C.api.openMeteo}?latitude=${lat}&longitude=${lon}&hourly=${vars}`
      + `&models=icon_d2,ecmwf_ifs&forecast_days=${C.prognoseTage + 1}&timezone=GMT&timeformat=unixtime`;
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

  // ---------- alles zusammen ----------
  async function holePrognose(lat, lon) {
    const key = `hz:${lat.toFixed(3)},${lon.toFixed(3)}`;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && Date.now() - c.geholt < C.cacheMinuten * 60e3) return c;
    } catch (e) { /* egal */ }

    const [om, arome, claef] = await Promise.allSettled([
      holeOpenMeteo(lat, lon),
      holeGeosphere(C.api.aromeDataset, ['2t', 'tp', 'sund', 'tcc'], lat, lon),
      holeGeosphere(C.api.claefDataset, ['2t_p10', '2t_p50', '2t_p90', 'tp_p10', 'tp_p50', 'tp_p90', 'sund_p50'], lat, lon),
    ]);
    if (om.status !== 'fulfilled') throw new Error('Open-Meteo nicht erreichbar: ' + om.reason.message);

    const h = om.value.hourly;
    const omZeiten = h.time.map((s) => s * 1000);
    const start = vollStunde(Date.now());
    const ende = start + C.prognoseTage * 24 * STUNDE;
    const zeiten = omZeiten.filter((t) => t >= start && t < ende);
    const om_ = (name) => aufRaster(zeiten, omZeiten, h[name] || []);

    const daten = {
      geholt: Date.now(),
      zeiten,
      istTag: om_('is_day_ecmwf_ifs').map((v, i) => v ?? om_('is_day_icon_d2')[i]),
      icon: {
        t: om_('temperature_2m_icon_d2'), rr: om_('precipitation_icon_d2'),
        sonne: om_('sunshine_duration_icon_d2'),
        tief: om_('cloud_cover_low_icon_d2'), mittel: om_('cloud_cover_mid_icon_d2'), hoch: om_('cloud_cover_high_icon_d2'),
      },
      ecmwf: {
        t: om_('temperature_2m_ecmwf_ifs'), rr: om_('precipitation_ecmwf_ifs'),
        sonne: om_('sunshine_duration_ecmwf_ifs'),
        tief: om_('cloud_cover_low_ecmwf_ifs'), mittel: om_('cloud_cover_mid_ecmwf_ifs'), hoch: om_('cloud_cover_high_ecmwf_ifs'),
      },
      arome: null, claef: null, fehler: [],
    };

    if (arome.status === 'fulfilled') {
      const a = arome.value;
      daten.arome = {
        referenz: a.referenz,
        t: aufRaster(zeiten, a.zeiten, a['2t']),
        rr: aufRaster(zeiten, a.zeiten, stundenwerte(a.tp)),
        sonne: aufRaster(zeiten, a.zeiten, a.sund),
        wolken: aufRaster(zeiten, a.zeiten, a.tcc),
      };
    } else daten.fehler.push('AROME (GeoSphere) nicht verfügbar: ' + arome.reason.message);

    if (claef.status === 'fulfilled') {
      const c = claef.value;
      daten.claef = { referenz: c.referenz };
      for (const k of ['2t_p10', '2t_p50', '2t_p90', 'sund_p50']) daten.claef[k] = aufRaster(zeiten, c.zeiten, c[k]);
      for (const k of ['tp_p10', 'tp_p50', 'tp_p90']) daten.claef[k] = aufRaster(zeiten, c.zeiten, stundenwerte(c[k]));
    } else daten.fehler.push('C-LAEF (GeoSphere) nicht verfügbar: ' + claef.reason.message);

    try { sessionStorage.setItem(key, JSON.stringify(daten)); } catch (e) { /* voll */ }
    return daten;
  }

  return { sucheOrt, holePrognose, stundenwerte };
})();
