// Abgeleitete Reihen (Hauptmodell, Spannbreiten) und Suche nach Heuernte-Fenstern
HZ.heu = (() => {
  const C = HZ.config;
  const { STUNDE, teile } = HZ.zeit;

  const min = (a) => (a.length ? Math.min(...a) : null);
  const max = (a) => (a.length ? Math.max(...a) : null);
  const da = (...v) => v.filter((x) => x != null && !Number.isNaN(x));

  // Taupunkt aus Temperatur und relativer Feuchte (Magnus-Formel)
  function taupunkt(t, rf) {
    if (t == null || rf == null || rf <= 0) return null;
    const a = 17.62, b = 243.12;
    const g = Math.log(Math.min(rf, 100) / 100) + (a * t) / (b + t);
    return (b * g) / (a - g);
  }

  // Hauptmodell je Stunde: AROME, danach ICON-D2 oder ECMWF als Ersatz
  function aufbereiten(d) {
    const n = d.zeiten.length;
    const A = d.arome, I = d.icon, E = d.ecmwf, L = d.claef;
    const g = (m, k, i) => (m && m[k] ? m[k][i] : null);
    const r = {
      quelle: [], t: [], rr: [], schnee: [], rf: [], tMin: [], tMax: [], rrMin: [], rrMax: [],
      sonne: [], hoch: [], mittel: [], tief: [], trocken: [], rrRegen: [],
      et0: [], td: [], cape: [], boeen: [], rrAndereMax: [],
    };
    for (let i = 0; i < n; i++) {
      const quelle = g(A, 't', i) != null ? 'arome' : g(I, 't', i) != null ? 'icon' : 'ecmwf';
      const H = { arome: A, icon: I, ecmwf: E }[quelle];
      r.quelle.push(quelle);
      r.t.push(g(H, 't', i));
      r.rr.push(g(H, 'rr', i));
      r.schnee.push(g(H, 'schnee', i));
      r.rf.push(g(H, 'rf', i) ?? g(E, 'rf', i) ?? g(I, 'rf', i));

      // Temperatur-Spannbreite aus allen Modellen (inkl. Hauptmodell) und C-LAEF 10/90 %
      const tAndere = da(
        g(A, 't', i), g(I, 't', i), g(E, 't', i),
        g(L, '2t_p10', i), g(L, '2t_p90', i),
      );
      r.tMin.push(min(tAndere)); r.tMax.push(max(tAndere));

      // Niederschlags-Spannbreite aus allen Modellen
      const rrAlle = da(g(A, 'rr', i), g(I, 'rr', i), g(E, 'rr', i), g(L, 'tp_p10', i), g(L, 'tp_p90', i));
      r.rrMin.push(min(rrAlle)); r.rrMax.push(max(rrAlle));

      // Sonnenschein: Anteil der Stunde (0..1)
      const s = g(H, 'sonne', i) ?? g(L, 'sund_p50', i) ?? g(I, 'sonne', i) ?? g(E, 'sonne', i);
      r.sonne.push(s == null ? null : Math.min(1, s / 3600));

      // Wolkenschichten: ICON-D2, sonst ECMWF
      for (const k of ['hoch', 'mittel', 'tief']) r[k].push(g(I, k, i) ?? g(E, k, i));

      // trocken? Regen zählt, wenn AROME oder ICON-D2 ihn rechnen (Schauer liegen in beiden oft daneben);
      // ohne beide das Ersatz-Hauptmodell (ECMWF)
      const fein = da(g(A, 'rr', i), g(I, 'rr', i));
      const haupt = fein.length ? Math.max(...fein) : r.rr[i];
      r.rrRegen.push(haupt);
      const andere = da(
        quelle !== 'ecmwf' ? g(E, 'rr', i) : null,
        g(L, 'tp_p50', i),
      );
      r.trocken.push(haupt == null ? null
        : haupt < C.trockenHauptmodell && andere.every((x) => x <= C.trockenAndere));

      // für die Heutrocknung: Verdunstung, Taupunkt, Gewitter, Böen, Regenrisiko
      r.et0.push(g(I, 'et0', i) ?? g(E, 'et0', i));
      r.td.push(taupunkt(r.t[i], r.rf[i]));
      r.cape.push(g(H, 'cape', i) ?? g(I, 'cape', i) ?? g(E, 'cape', i));
      r.boeen.push(g(H, 'boeen', i) ?? g(I, 'boeen', i) ?? g(E, 'boeen', i));
      const risiko = da(...andere, g(L, 'tp_p90', i));
      r.rrAndereMax.push(risiko.length ? Math.max(...risiko) : null);
    }
    return r;
  }

  // Fenster: beginnt zur Startstunde (startStunde < 0: zu jeder Stunde), muss `stunden` lang durchgehend trocken sein
  function sucheFenster(zeiten, trocken, stunden, startStunde) {
    const fenster = [];
    for (let i = 0; i < zeiten.length; i++) {
      if (startStunde >= 0 && teile(zeiten[i]).stunde !== startStunde) continue;
      if (i + stunden > zeiten.length) break;
      let ok = true;
      for (let j = i; j < i + stunden; j++) if (trocken[j] !== true) { ok = false; break; }
      if (ok) fenster.push({ von: zeiten[i], bis: zeiten[i] + stunden * STUNDE, i0: i, i1: i + stunden });
    }
    return fenster;
  }

  // Heutage: Mähen am Tag 1 zur Stunde `maeh`, Einfahren fertig am Tag n um `ende` Uhr; dazwischen durchgehend trocken.
  // Das Ende wird über den Kalendertag gesucht, damit Sommer-/Winterzeit-Tage (23/25 h) richtig zählen.
  function sucheHeutage(zeiten, trocken, n, maeh, ende) {
    const fenster = [];
    for (let i = 0; i < zeiten.length; i++) {
      if (teile(zeiten[i]).stunde !== maeh) continue;
      let tage = 1, j = i + 1, frei = trocken[i] === true;
      for (; j < zeiten.length && frei; j++) {
        if (teile(zeiten[j]).tag !== teile(zeiten[j - 1]).tag) tage++;
        if (tage === n && teile(zeiten[j]).stunde === ende) break;
        if (trocken[j] !== true) frei = false;
      }
      if (j >= zeiten.length) break; // Prognose zu kurz
      if (frei) fenster.push({ von: zeiten[i], bis: zeiten[j], i0: i, i1: j });
    }
    return fenster;
  }

  // Tageshöchsttemperatur (Hauptmodell) je Kalendertag
  function tagesMaxima(zeiten, t) {
    const m = {};
    zeiten.forEach((z, i) => {
      if (t[i] == null) return;
      const k = `${teile(z).tag}.${teile(z).monat}`;
      m[k] = m[k] == null ? t[i] : Math.max(m[k], t[i]);
    });
    return m;
  }

  // Fenster nach Temperatur trennen: warm = an jedem berührten Tag Tmax >= Schwelle
  function nachTemperatur(fenster, zeiten, t, schwelle) {
    const tm = tagesMaxima(zeiten, t);
    const warm = [], kalt = [];
    for (const f of fenster) {
      const tage = new Set();
      for (let i = f.i0; i < Math.min(f.i1, zeiten.length); i++) tage.add(`${teile(zeiten[i]).tag}.${teile(zeiten[i]).monat}`);
      const werte = [...tage].map((k) => tm[k]).filter((x) => x != null);
      const tmax = werte.length ? Math.min(...werte) : null;
      (tmax != null && tmax >= schwelle ? warm : kalt).push({ ...f, tmax });
    }
    return { warm, kalt };
  }

  // Schraffur: jedes Fenster auf die ganze umgebende Trockenphase erweitern (auch vor dem Mähen / nach dem Einfahren)
  function trockenphasen(fenster, trocken) {
    return fenster.map((f) => {
      let a = f.i0, b = f.i1;
      while (a > 0 && trocken[a - 1] === true) a--;
      while (b < trocken.length && trocken[b] === true) b++;
      return { ...f, i0: a, i1: b };
    });
  }

  // überlappende Fenster zu Bereichen zusammenfassen (für die Schraffur)
  function vereinige(fenster) {
    const out = [];
    for (const f of fenster) {
      const l = out[out.length - 1];
      if (l && f.i0 <= l.i1) l.i1 = Math.max(l.i1, f.i1);
      else out.push({ i0: f.i0, i1: f.i1 });
    }
    return out;
  }

  return { aufbereiten, sucheFenster, sucheHeutage, trockenphasen, vereinige, tagesMaxima, nachTemperatur };
})();
