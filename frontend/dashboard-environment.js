const weatherMeasurements = [
  ['temperature_2m', 'Temperature'],
  ['apparent_temperature', 'Feels like'],
  ['relative_humidity_2m', 'Humidity'],
  ['wind_speed_10m', 'Wind speed'],
  ['wind_gusts_10m', 'Wind gusts'],
  ['precipitation', 'Precipitation'],
];
const airMeasurements = [
  ['us_aqi', 'U.S. AQI'],
  ['pm2_5', 'PM2.5'],
  ['pm10', 'PM10'],
  ['ozone', 'Ozone'],
];
const charts = {};

function clearConditions() {
  document.getElementById('conditions').replaceChildren();
  for (const kind of ['weather', 'air']) {
    charts[kind]?.destroy();
    delete charts[kind];
    document.getElementById(kind + '-chart-wrap').hidden = true;
    setStatus(kind + '-status');
  }
}

function addReading(label, value, unit) {
  document.getElementById('conditions').append(textElement('dt', label), textElement('dd', measurement(value, unit)));
}

function drawForecast(kind, labels, datasets) {
  if (!datasets.some((dataset) => dataset.data.some((value) => Number.isFinite(value)))) {
    setStatus(kind + '-status', 'No forecast readings are available.');
    return;
  }
  if (!window.Chart) {
    setStatus(kind + '-status', 'The chart library could not load.', true);
    return;
  }

  document.getElementById(kind + '-chart-wrap').hidden = false;
  charts[kind] = new Chart(document.getElementById(kind + '-chart'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      animation: false,
      maintainAspectRatio: false,
      spanGaps: false,
      scales: { x: { ticks: { maxTicksLimit: 8 } } },
    },
  });
}

function renderWeather(weather) {
  for (const [key, label] of weatherMeasurements) {
    addReading(label, weather.current?.[key], weather.units.current[key]);
  }
  const reference = weather.current?.time ? Date.parse(weather.current.time) : Date.now();
  const visibility = weather.hourly.filter((row) => Date.parse(row.time) <= reference).at(-1);
  addReading('Visibility (hourly)', visibility?.visibility, weather.units.hourly.visibility);

  const rows = weather.daily;
  const units = weather.units.daily;
  drawForecast('weather', rows.map((row) => row.date), [
    { label: 'High' + (units.temperature_2m_max ? ` (${units.temperature_2m_max})` : ''),
      data: rows.map((row) => row.temperature_2m_max), borderColor: '#34495e' },
    { label: 'Low' + (units.temperature_2m_min ? ` (${units.temperature_2m_min})` : ''),
      data: rows.map((row) => row.temperature_2m_min), borderColor: '#737373', borderDash: [5, 4] },
  ]);
}

function renderAirQuality(airQuality) {
  for (const [key, label] of airMeasurements) {
    addReading(label, airQuality.current?.[key], airQuality.units.current[key]);
  }
  const reference = airQuality.current?.time ? Date.parse(airQuality.current.time) : Date.now();
  const rows = airQuality.hourly.filter((row) => Date.parse(row.time) >= reference).slice(0, 24);
  const localTime = new Intl.DateTimeFormat(undefined, {
    timeZone: airQuality.timezone, month: 'short', day: 'numeric', hour: 'numeric',
  });
  const unit = airQuality.units.hourly.us_aqi;
  drawForecast('air', rows.map((row) => localTime.format(new Date(row.time))), [
    { label: 'U.S. AQI' + (unit ? ` (${unit})` : ''), data: rows.map((row) => row.us_aqi), borderColor: '#34495e' },
  ]);
}

function loadConditions(view) {
  const { latitude, longitude, timezone } = view.site;
  const params = new URLSearchParams({ latitude, longitude, timezone });
  return loadSection(view, '/api/environment?' + params, 'conditions-status', 'Loading conditions…', (result) => {
    const { weather, airQuality, issues } = result;
    if (weather) renderWeather(weather);
    else setStatus('weather-status', issues.weather?.message ?? 'Weather forecast unavailable.', true);
    if (airQuality) renderAirQuality(airQuality);
    else setStatus('air-status', issues.airQuality?.message ?? 'Air-quality forecast unavailable.', true);
    const messages = Object.values(issues).map((issue) => issue.message);
    if (messages.length) setStatus('conditions-status', messages.join(' '), true);
  }, () => {
    setStatus('weather-status', 'Weather forecast unavailable.');
    setStatus('air-status', 'Air-quality forecast unavailable.');
  });
}
