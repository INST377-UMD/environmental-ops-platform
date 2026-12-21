// UPDATE HERE!!!! I am SORRY BUT HADDDDDD to use AI to help debug so I could track that my
// Express routes work together. I know the guidelines allow us to use AI for bug fixes so this is
// my reasoning:
// The test uses fake responses (Supa, API endpoints, etc) to 
// verify that the app can actually list sites, update the thresholds, recalculate risk, etc
// I USED THIS APPROACH BECAUSE I'd be rerunning these same checks after a code change instead of having
// to mess with my database for testing. I had an SQL course last semester, so I understand 
// db cleanup/mngmnt in general is legit the WORST experience OF ALL TIME so I decided
// to go this route instead.

const assert = require('node:assert/strict');
const http = require('node:http');
const { Duplex } = require('node:stream');
const test = require('node:test');
const app = require('../index');

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    let raw = '';
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, done) {
        raw += chunk.toString();
        done();
      },
    });
    socket.on('error', reject);
    socket.on('finish', () => {
      const boundary = raw.indexOf('\r\n\r\n');
      const headers = raw.slice(0, boundary);
      const payload = raw.slice(boundary + 4);
      try {
        const body = /Content-Type: application\/json/i.test(headers) ? JSON.parse(payload) : payload;
        resolve({ status: Number(headers.split(' ')[1]), body });
      } catch (error) {
        reject(error);
      }
    });
    server.emit('connection', socket);
    const json = body === undefined ? '' : JSON.stringify(body);
    const headers = json ? `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(json)}\r\n` : '';
    socket.push(`${method} ${path} HTTP/1.0\r\n${headers}\r\n${json}`);
  });
}
test('stored sites, threshold edits, current risk, and site-scoped task updates with mocked services', async (t) => {
  const ids = {
    site: '00000000-0000-4000-8000-000000000001',
    otherSite: '00000000-0000-4000-8000-000000000002',
    rule: '00000000-0000-4000-8000-000000000003',
    task: '00000000-0000-4000-8000-000000000005',
  };
  const tables = {
    monitored_sites: [{ id: ids.site, name: 'Test fixture', latitude: 39, longitude: -77, timezone: 'UTC' }],
    environmental_risk_rules: [{
      id: ids.rule, site_id: ids.site, metric: 'temperature_2m', unit: '°F',
      comparison: 'gte', threshold: 91, severity: 'HIGH',
    }],
    mitigation_tasks: [],
  };
  const now = new Date().toISOString().slice(0, 16);
  let upstreamCalls = 0;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = 'https://database.invalid';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test-fixture';
  t.after(() => {
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = originalKey;
  });

  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname.endsWith('open-meteo.com')) {
      upstreamCalls += 1;
      assert.equal(url.searchParams.get('latitude'), '39');
      assert.equal(url.searchParams.get('longitude'), '-77');
      assert.equal(url.searchParams.get('timezone'), 'UTC');
      if (url.hostname === 'api.open-meteo.com') {
        return Response.json({
          timezone: 'GMT', utc_offset_seconds: 0,
          current: { time: now, temperature_2m: 91 },
          current_units: { temperature_2m: '°F' },
        });
      }
      return Response.json({ timezone: 'GMT', utc_offset_seconds: 0, current: { time: now, us_aqi: 20 } });
    }

    assert.equal(url.hostname, 'database.invalid');
    const table = url.pathname.split('/').at(-1);
    const rows = tables[table];
    assert.ok(rows, 'mock table must exist');
    if (table === 'mitigation_tasks') {
      assert.equal(url.searchParams.get('select'), 'id,site_id,title,status,created_at,completed_at');
    }
    let matches = rows.filter((row) =>
      ['id', 'site_id'].every((column) => !url.searchParams.has(column) ||
        url.searchParams.get(column) === 'eq.' + row[column]));

    if (options.method === 'POST') {
      assert.equal(table, 'mitigation_tasks');
      const row = { ...JSON.parse(options.body), id: ids.task, status: 'OPEN', completed_at: null };
      rows.push(row);
      matches = [row];
    }

    if (options.method === 'PATCH') {
      const changes = JSON.parse(options.body);
      for (const row of matches) {
        const previousStatus = row.status;
        Object.assign(row, changes);
        if (table === 'mitigation_tasks') {
          if (row.status !== 'COMPLETED') row.completed_at = null;
          else if (previousStatus !== 'COMPLETED') row.completed_at = now;
        }
      }
    }

    const acceptsObject = new Headers(options.headers).get('accept')?.includes('object+json');
    return Response.json(acceptsObject ? matches[0] : matches,
      { status: options.method === 'POST' ? 201 : 200 });
  });

  const base = '/api/sites/' + ids.site;
  assert.equal((await request('GET', '/api/sites')).body.sites[0].timezone, 'UTC');
  assert.equal((await request('PATCH', base, { name: 'Changed' })).status, 404);
  assert.equal((await request('GET', base + '/assessments')).status, 404);
  assert.equal((await request('POST', base + '/assessments', {})).status, 404);

  const rulePath = base + '/rules/' + ids.rule;
  assert.equal((await request('PATCH', rulePath, { threshold: '91' })).status, 400);
  assert.equal((await request('PATCH', rulePath, { threshold: 91, comparison: 'gt' })).status, 400);
  assert.equal((await request('GET', base + '/rules')).body.rules[0].unit, '°F');
  assert.equal((await request('GET', base + '/risk')).body.assessment.severity, 'HIGH');
  assert.equal((await request('PATCH', rulePath, { threshold: 100 })).status, 200);
  assert.equal((await request('GET', base + '/risk')).body.assessment.severity, 'LOW');
  assert.equal(upstreamCalls, 4);

  assert.equal((await request('POST', base + '/tasks', { title: '   ' })).status, 400);
  assert.equal((await request('POST', base + '/tasks', { title: 'Close demo entrance' })).status, 201);
  const taskPath = base + '/tasks/' + ids.task;
  assert.equal((await request('PATCH', '/api/sites/' + ids.otherSite + '/tasks/' + ids.task,
    { status: 'COMPLETED' })).status, 404);
  const completed = await request('PATCH', taskPath, { status: 'COMPLETED' });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.task.completed_at, now);
  assert.equal((await request('GET', base + '/tasks')).body.tasks[0].status, 'COMPLETED');
  assert.equal((await request('PATCH', taskPath, { status: 'done' })).status, 400);
  const reopened = await request('PATCH', taskPath, { status: 'OPEN' });
  assert.equal(reopened.body.task.completed_at, null);
  assert.equal(reopened.body.task.status, 'OPEN');
});

test('location search uses Open-Meteo directly and filters unusable results', async (t) => {
  let upstreamCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input) => {
    upstreamCalls += 1;
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://geocoding-api.open-meteo.com/v1/search');
    assert.equal(url.searchParams.get('name'), 'College Park');
    assert.equal(url.searchParams.get('count'), '5');
    return Response.json({ results: [
      { name: 'College Park', latitude: 38.98, longitude: -76.94, timezone: 'America/New_York' },
      { name: 'Invalid', latitude: 91, longitude: -76.94, timezone: 'America/New_York' },
    ] });
  });

  assert.equal((await request('GET', '/api/locations?q=x')).status, 400);
  assert.equal(upstreamCalls, 0);
  const response = await request('GET', '/api/locations?q=College%20Park');
  assert.equal(response.status, 200);
  assert.equal(upstreamCalls, 1);
  assert.deepEqual(response.body.locations, [
    { id: null, name: 'College Park', latitude: 38.98, longitude: -76.94,
      timezone: 'America/New_York', country: null, admin1: null, admin2: null },
  ]);
});

test('all approved locations use the same provider options with distinct coordinates', async (t) => {
  const locations = [
    [38.98737, -76.94211],
    [38.336502, -75.084908],
    [39.575378, -76.995811],
  ];
  const requests = new Map();
  const timezone = 'America/New_York';
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input);
    const latitude = Number(url.searchParams.get('latitude'));
    const longitude = Number(url.searchParams.get('longitude'));
    assert.ok(locations.some(([lat, lon]) => lat === latitude && lon === longitude));
    const params = new URLSearchParams(url.search);
    params.delete('latitude');
    params.delete('longitude');
    const previous = requests.get(url.hostname) ?? [];
    previous.push(params.toString());
    requests.set(url.hostname, previous);
    return Response.json({
      timezone, utc_offset_seconds: -18000,
      current: { time: '2026-12-20T12:00' },
    });
  });

  for (const [latitude, longitude] of locations) {
    const query = new URLSearchParams({ latitude, longitude, timezone });
    const response = await request('GET', '/api/environment?' + query);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.location, { latitude, longitude, timezone });
  }

  assert.equal(requests.size, 2);
  for (const values of requests.values()) {
    assert.equal(values.length, locations.length);
    assert.equal(new Set(values).size, 1);
    const options = new URLSearchParams(values[0]);
    assert.equal(options.get('timezone'), timezone);
    assert.equal(options.get('forecast_days'), '7');
  }
  const weather = new URLSearchParams(requests.get('api.open-meteo.com')[0]);
  assert.equal(weather.get('precipitation_unit'), 'inch');
  assert.equal(weather.get('wind_speed_unit'), 'mph');
  assert.equal(weather.get('temperature_unit'), 'fahrenheit');
  assert.match(weather.get('hourly'), /visibility/);
  const airQuality = new URLSearchParams(requests.get('air-quality-api.open-meteo.com')[0]);
  assert.equal(airQuality.get('current'), 'us_aqi,pm10,pm2_5,ozone');
  assert.equal(airQuality.get('hourly'), airQuality.get('current'));

  const invalidQueries = [
    'latitude=91&longitude=-77',
    'latitude=39&longitude=-181',
    'latitude=0x27&longitude=-77',
    'latitude=39&latitude=40&longitude=-77',
    'latitude=&longitude=-77',
  ];
  for (const query of invalidQueries) {
    assert.equal((await request('GET', '/api/environment?' + query + '&timezone=America%2FNew_York')).status, 400);
  }
  assert.equal([...requests.values()].flat().length, 6);
});
