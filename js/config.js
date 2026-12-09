// heuZeit – zentrale Einstellungen
window.HZ = window.HZ || {};

HZ.config = {
  zeitzone: 'Europe/Vienna',
  prognoseTage: 5,

  // Schwellen für eine "trockene" Stunde (mm pro Stunde)
  trockenHauptmodell: 0.1, // Hauptmodell muss darunter liegen
  trockenAndere: 0.5,      // kein anderes Modell darf darüber liegen

  // Beginn des Trocken-Fensters je Auswahl (Stunde in österreichischer Zeit)
  startZeiten: { 0: '00:00', 9: 'Vormittag', 12: 'Mittag', 18: 'Abend' },

  cacheMinuten: 15,

  api: {
    openMeteo: 'https://api.open-meteo.com/v1/forecast',
    openMeteoArchiv: 'https://historical-forecast-api.open-meteo.com/v1/forecast',
    geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
    nominatim: 'https://nominatim.openstreetmap.org/search',
    geosphere: 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast',
    aromeDataset: 'nwp-v2-1h-1km',
    claefDataset: 'ensemble-v2-1h-1km',
    nowcastDataset: 'nowcast-v1-15min-1km',
  },
};
