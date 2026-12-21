const express = require('express');

const router = express.Router();
const pendingEnvironment = new Map();
const timeoutMs = 8000;

const weatherFields = {
  current: [
    'temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'precipitation',
    'weather_code', 'wind_speed_10m', 'wind_gusts_10m', 'rain', 'showers', 'snowfall',
  ],
  hourly: [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
    'precipitation_probability', 'precipitation', 'weather_code', 'wind_speed_10m',
    'wind_gusts_10m', 'visibility',
  ],
  daily: [
    'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'apparent_temperature_max',
    'precipitation_sum', 'precipitation_probability_max', 'wind_speed_10m_max', 'wind_gusts_10m_max',
  ],
};

const airQualityMetrics = ['us_aqi', 'pm10', 'pm2_5', 'ozone'];
const airQualityFields = { current: airQualityMetrics, hourly: airQualityMetrics };

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function fetchOpenMeteo(endpoint, parameters) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(parameters).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Open-Meteo returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  if (!isObject(data) || data.error === true) {
    throw new Error('Unexpected Open-Meteo response.');
  }
  return data;
}

function validCoordinates(latitude, longitude) {
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

function parseCoordinate(value) {
  if (typeof value !== 'string' || value.length > 40 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    return NaN;
  }
  return Number(value);
}

function validTimeZone(value) {
  if (typeof value !== 'string' || value.length > 100 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(value)) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function toInstant(localTime, offsetSeconds) {
  if (typeof localTime !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(localTime)) {
    return null;
  }
  // Open-Meteo uses its returned fixed offset for every local timestamp in this response.
  const timeAsUtc = Date.parse(localTime + 'Z');
  if (!Number.isFinite(timeAsUtc)) return null;
  return new Date(timeAsUtc - offsetSeconds * 1000).toISOString();
}

function normalizeRow(section, metrics, timestamp, index) {
  const row = { ...timestamp };
  for (const metric of metrics) {
    let measurement = section[metric];
    if (index !== undefined) {
      measurement = Array.isArray(measurement) ? measurement[index] : null;
    }
    row[metric] = Number.isFinite(measurement) ? measurement : null;
  }
  return row;
}

function normalizeEnvironment(data, fields) {
  const offset = data.utc_offset_seconds;
  if (!validTimeZone(data.timezone) || !Number.isInteger(offset) || Math.abs(offset) > 86400) {
    throw new Error('Missing Open-Meteo time zone metadata.');
  }

  const result = { timezone: data.timezone, utcOffsetSeconds: offset, units: {} };
  for (const [period, metrics] of Object.entries(fields)) {
    const section = isObject(data[period]) ? data[period] : {};
    const sourceUnits = data[period + '_units'];
    result.units[period] = Object.fromEntries(metrics.map((metric) => [
      metric, typeof sourceUnits?.[metric] === 'string' ? sourceUnits[metric] : null,
    ]));

    if (period === 'current') {
      const time = toInstant(section.time, offset);
      result.current = time ? normalizeRow(section, metrics, { time }) : null;
      if (result.current) {
        result.current.intervalSeconds = Number.isFinite(section.interval) ? section.interval : null;
      }
      continue;
    }

    result[period] = [];
    if (!Array.isArray(section.time)) continue;

    for (const [index, sourceTime] of section.time.entries()) {
      if (period === 'daily') {
        if (typeof sourceTime === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sourceTime)) {
          result.daily.push(normalizeRow(section, metrics, { date: sourceTime }, index));
        }
      } else {
        const time = toInstant(sourceTime, offset);
        if (time) result.hourly.push(normalizeRow(section, metrics, { time }, index));
      }
    }
  }

  if (!result.current && !result.hourly.length && !result.daily?.length) {
    throw new Error('Open-Meteo returned no usable timestamps.');
  }
  return result;
}

async function getWeather(location) {
  const data = await fetchOpenMeteo('https://api.open-meteo.com/v1/forecast', {
    ...location,
    forecast_days: 7,
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    current: weatherFields.current.join(','),
    hourly: weatherFields.hourly.join(','),
    daily: weatherFields.daily.join(','),
  });
  return normalizeEnvironment(data, weatherFields);
}

async function getAirQuality(location) {
  const data = await fetchOpenMeteo('https://air-quality-api.open-meteo.com/v1/air-quality', {
    ...location,
    forecast_days: 7,
    current: airQualityMetrics.join(','),
    hourly: airQualityMetrics.join(','),
  });
  return normalizeEnvironment(data, airQualityFields);
}

function upstreamIssue(label, error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return { status: 504, message: `${label} request timed out.` };
  }
  return { status: 502, message: `${label} data is unavailable.` };
}

async function getEnvironment(location) {
  const [weather, airQuality] = await Promise.allSettled([getWeather(location), getAirQuality(location)]);
  const issues = {};
  if (weather.status === 'rejected') issues.weather = upstreamIssue('Weather forecast', weather.reason);
  if (airQuality.status === 'rejected') issues.airQuality = upstreamIssue('Air quality', airQuality.reason);

  return {
    location,
    weather: weather.value ?? null,
    airQuality: airQuality.value ?? null,
    issues,
  };
}

function loadEnvironment(location) {
  const { latitude, longitude, timezone } = location;
  const key = JSON.stringify([latitude, longitude, timezone]);
  if (!pendingEnvironment.has(key)) {
    const request = getEnvironment({ latitude, longitude, timezone })
      .finally(() => pendingEnvironment.delete(key));
    pendingEnvironment.set(key, request);
  }
  return pendingEnvironment.get(key);
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/locations', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const length = [...query].length;
  if (length < 2 || length > 100 || /[\x00-\x1f\x7f]/.test(query)) {
    return res.status(400).json({ error: 'Enter a location search of 2 to 100 characters.' });
  }

  try {
    const data = await fetchOpenMeteo('https://geocoding-api.open-meteo.com/v1/search', {
      name: query, count: 5, language: 'en', format: 'json',
    });
    const results = data.results === undefined ? [] : data.results;
    if (!Array.isArray(results)) throw new Error('Invalid geocoding results.');

    const locations = results
      .filter((location) => isObject(location) && typeof location.name === 'string' &&
        location.name.trim() && validCoordinates(location.latitude, location.longitude) &&
        validTimeZone(location.timezone))
      .map(({ id, name, latitude, longitude, timezone, country, admin1, admin2 }) => ({
        id: id ?? null, name, latitude, longitude, timezone,
        country: country ?? null, admin1: admin1 ?? null, admin2: admin2 ?? null,
      }));
    return res.json({ locations });
  } catch (error) {
    const issue = upstreamIssue('Location search', error);
    return res.status(issue.status).json({ error: issue.message });
  }
});

router.get('/environment', async (req, res) => {
  const latitude = parseCoordinate(req.query.latitude);
  const longitude = parseCoordinate(req.query.longitude);
  const timezone = req.query.timezone;
  if (!validCoordinates(latitude, longitude) || !validTimeZone(timezone)) {
    return res.status(400).json({ error: 'Provide valid latitude, longitude, and an IANA time zone.' });
  }

  const result = await loadEnvironment({ latitude, longitude, timezone });
  if (!result.weather && !result.airQuality) {
    const status = result.issues.weather.status === 504 && result.issues.airQuality.status === 504 ? 504 : 502;
    return res.status(status).json({ error: 'Environmental data is unavailable.', issues: result.issues });
  }
  return res.json(result);
});

module.exports = { router, loadEnvironment };
