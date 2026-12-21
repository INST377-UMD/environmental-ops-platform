const siteSelect = document.getElementById('site-select');
const sites = new Map();
const siteMarkers = new Map();
let map;
let markerLayer;
let activeSite;

function setStatus(id, message = '', error = false) {
  const status = document.getElementById(id);
  status.textContent = message;
  status.classList.toggle('error', error);
}

async function request(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(path, {
    method,
    signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error ?? `Request failed (HTTP ${response.status}).`);
  }
  return data;
}

function sitePath(view, suffix) {
  return `/api/sites/${encodeURIComponent(view.site.id)}${suffix}`;
}

function textElement(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function measurement(value, unit) {
  if (value == null || !Number.isFinite(Number(value))) return 'Unavailable';
  const display = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(Number(value));
  return unit ? `${display} ${unit}` : display;
}

function loadSection(view, path, statusId, loading, render, onError) {
  const load = Symbol();
  view.loads[statusId] = load;
  const isCurrent = () => activeSite === view && view.loads[statusId] === load;
  setStatus(statusId, loading);
  return request(path, { signal: view.controller.signal }).then((data) => {
    if (!isCurrent()) return;
    setStatus(statusId);
    render(data);
  }).catch((error) => {
    if (!isCurrent() || error.name === 'AbortError') return;
    setStatus(statusId, error.message, true);
    onError?.();
  });
}

function initializeMap() {
  if (!window.L) {
    document.getElementById('site-map').hidden = true;
    setStatus('map-status', 'The map could not load. Use the site selector.', true);
    return;
  }

  map = L.map('site-map', { scrollWheelZoom: false });
  markerLayer = L.layerGroup().addTo(map);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  });
  tiles.on('tileerror', () => setStatus('map-status', 'Some map tiles are unavailable.', true));
  tiles.addTo(map);
}

function renderSiteMarkers() {
  if (!map) return;
  markerLayer.clearLayers();
  siteMarkers.clear();

  for (const site of sites.values()) {
    const marker = L.marker([site.latitude, site.longitude], { title: site.name, alt: site.name });
    marker.addTo(markerLayer).bindPopup(textElement('p', site.name));
    marker.on('click', () => selectSite(site.id, false));
    siteMarkers.set(site.id, marker);
  }

  if (siteMarkers.size) {
    const coordinates = [...siteMarkers.values()].map((marker) => marker.getLatLng());
    map.fitBounds(coordinates, { padding: [25, 25], maxZoom: 12 });
  }
}

function selectSite(id, openPopup = true) {
  const site = sites.get(id);
  if (!site || activeSite?.site.id === id) return;
  activeSite?.controller.abort();
  const view = { site, controller: new AbortController(), loads: {} };
  activeSite = view;
  siteSelect.value = id;

  for (const [markerId, marker] of siteMarkers) {
    marker.setOpacity(markerId === id ? 1 : .65);
  }
  if (openPopup) siteMarkers.get(id)?.openPopup();

  clearConditions();
  clearOperations();
  loadConditions(view);
  loadRisk(view);
  loadThresholds(view);
  loadTasks(view);
}

async function loadSites() {
  setStatus('site-status', 'Loading monitored sites…');
  try {
    const result = await request('/api/sites');
    sites.clear();
    for (const site of result.sites) sites.set(site.id, site);
    siteSelect.replaceChildren(...[...sites.values()].map((site) => new Option(site.name, site.id)));
    siteSelect.disabled = !sites.size;
    setStatus('site-status', sites.size ? '' : 'No monitored sites are configured.');
    renderSiteMarkers();
    if (sites.size) selectSite(sites.keys().next().value, false);
  } catch (error) {
    setStatus('site-status', error.message, true);
  }
}

siteSelect.addEventListener('change', () => selectSite(siteSelect.value));
document.getElementById('task-form').addEventListener('submit', createTask);
initializeMap();
loadSites();
