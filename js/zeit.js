// Zeit-Hilfen: alles intern in Epoch-Millisekunden (UTC), Anzeige in österreichischer Zeit
HZ.zeit = (() => {
  const tz = HZ.config.zeitzone;
  const STUNDE = 3600e3;
  const fmtTeile = new Intl.DateTimeFormat('de-AT', {
    timeZone: tz, hour: '2-digit', hourCycle: 'h23', day: '2-digit', month: '2-digit', weekday: 'short',
  });
  const cache = new Map();

  function teile(ms) {
    if (cache.has(ms)) return cache.get(ms);
    const p = {};
    for (const t of fmtTeile.formatToParts(new Date(ms))) p[t.type] = t.value;
    const r = {
      stunde: parseInt(p.hour, 10),
      tag: p.day, monat: p.month,
      wochentag: p.weekday.replace('.', ''),
    };
    cache.set(ms, r);
    return r;
  }

  const tagLabel = (ms) => { const t = teile(ms); return `${t.wochentag} ${t.tag}.${t.monat}.`; };
  const zeitLabel = (ms) => `${tagLabel(ms)} ${String(teile(ms).stunde).padStart(2, '0')}:00`;
  const vollStunde = (ms) => Math.floor(ms / STUNDE) * STUNDE;

  return { STUNDE, teile, tagLabel, zeitLabel, vollStunde };
})();
