const severities = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'];
const metrics = {
  temperature_2m: { label: 'Air temperature', unit: '°F', source: 'weather', period: 'current' },
  apparent_temperature: { label: 'Apparent temperature', unit: '°F', source: 'weather', period: 'current' },
  relative_humidity_2m: { label: 'Relative humidity', unit: '%', source: 'weather', period: 'current' },
  wind_speed_10m: { label: 'Wind speed', unit: 'mp/h', source: 'weather', period: 'current' },
  wind_gusts_10m: { label: 'Wind gust', unit: 'mp/h', source: 'weather', period: 'current' },
  precipitation: { label: 'Preceding hourly precipitation', unit: 'inch', source: 'weather', period: 'hourly' },
  visibility: { label: 'Hourly visibility', unit: 'ft', source: 'weather', period: 'hourly' },
  us_aqi: { label: 'U.S. AQI', unit: 'USAQI', source: 'airQuality', period: 'current' },
  pm2_5: { label: 'PM2.5', unit: 'μg/m³', source: 'airQuality', period: 'current' },
  pm10: { label: 'PM10', unit: 'μg/m³', source: 'airQuality', period: 'current' },
  ozone: { label: 'Ozone', unit: 'μg/m³', source: 'airQuality', period: 'current' },
};

const maxAgeMs = 2 * 60 * 60 * 1000;
const maxFutureSkewMs = 5 * 60 * 1000;

function normalizedUnit(unit) {
  if (unit === 'µg/m³' || unit === 'ug/m³') return 'μg/m³';
  if (unit === 'mph') return 'mp/h';
  return unit;
}

// i seriously have no reason why I chose this complicated scope
// for my project
function convertMeasurement(value, sourceUnit, targetUnit) {
  const unit = normalizedUnit(sourceUnit);
  if (unit === targetUnit) return value;
  let factor;
  if (unit === 'm' && targetUnit === 'ft') factor = 0.3048;
  if (unit === 'mm' && targetUnit === 'inch') factor = 25.4;
  if (unit === 'km/h' && targetUnit === 'mp/h') factor = 1.609344;
  if (unit === 'm/s' && targetUnit === 'mp/h') factor = 0.44704;
  if (factor === undefined) return null;

  // Remove floating-point noise so an exact converted boundary still triggers.
  return Number((value / factor).toPrecision(15));
}

function measurementFor(metric, environment, now) {
  const source = environment[metric.source];
  if (!source) return { value: null, time: null, reason: 'source unavailable' };

  let row = source.current;
  if (metric.period === 'hourly') {
    row = null;
    for (const candidate of source.hourly) {
      const timestamp = Date.parse(candidate.time);
      if (timestamp <= now && (!row || timestamp > Date.parse(row.time))) row = candidate;
    }
  }

  const time = row?.time ?? null;
  if (!time) return { value: null, time, reason: 'no measurement time' };
  const age = now - Date.parse(time);
  if (!Number.isFinite(age) || age > maxAgeMs || age < -maxFutureSkewMs) {
    return { value: null, time, reason: 'measurement outside the allowed time window' };
  }
  if (!Number.isFinite(row[metric.name])) return { value: null, time, reason: 'measurement missing' };

  const sourceUnit = source.units?.[metric.period]?.[metric.name] ?? null;
  const sourceValue = row[metric.name];
  const value = convertMeasurement(sourceValue, sourceUnit, metric.unit);
  if (!Number.isFinite(value)) {
    return { value: null, time, sourceValue, sourceUnit, reason: 'measurement unit unavailable or incompatible' };
  }
  return { value, time, unit: metric.unit, sourceValue, sourceUnit };
}

function evaluateRisk(rules, environment, now = Date.now()) {
  let highestTriggeredSeverity = null;
  let unavailableCount = 0;

  const findings = rules.map((rule) => {
    const metric = Object.hasOwn(metrics, rule.metric) ? metrics[rule.metric] : null;
    const threshold = typeof rule.threshold === 'string' && rule.threshold.trim() ? Number(rule.threshold) : rule.threshold;
    const validRule = metric && Number.isFinite(threshold) && metric.unit === normalizedUnit(rule.unit) &&
      ['gte', 'lte'].includes(rule.comparison) && severities.includes(rule.severity);
    const measurement = validRule ?
      measurementFor({ ...metric, name: rule.metric }, environment, now) :
      { value: null, time: null, reason: 'unsupported rule configuration' };

    const triggered = measurement.value !== null &&
      (rule.comparison === 'gte' ? measurement.value >= threshold : measurement.value <= threshold);
    const comparison = rule.comparison === 'gte' ? 'at or above' : 'at or below';
    const label = metric?.label ?? rule.metric;
    let explanation;
    if (measurement.value === null) {
      unavailableCount += 1;
      explanation = `${label} could not be evaluated: ${measurement.reason}.`;
    } else {
      explanation = `${label} was ${measurement.value} ${measurement.unit}. The ${rule.severity} rule (${comparison} ${threshold} ${rule.unit}) ${triggered ? 'triggered' : 'did not trigger'}.`;
      if (triggered && severities.indexOf(rule.severity) > severities.indexOf(highestTriggeredSeverity)) {
        highestTriggeredSeverity = rule.severity;
      }
    }

    return { rule, measurement, triggered, explanation };
  });

  const complete = rules.length > 0 && unavailableCount === 0;
  return {
    evaluatedAt: new Date(now).toISOString(),
    severity: complete ? highestTriggeredSeverity ?? 'LOW' : 'UNAVAILABLE',
    highestTriggeredSeverity,
    complete,
    explanation: !rules.length ? 'No demonstration thresholds are configured.' :
      complete ? 'All configured rules were evaluated.' :
        `${unavailableCount} of ${rules.length} configured rules could not be evaluated.`,
    findings,
  };
}

module.exports = { evaluateRisk };
