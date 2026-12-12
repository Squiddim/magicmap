import type * as maplibregl from 'maplibre-gl';
import type { ItemStatus, ResortDetail } from '../shared/types.js';
import type { RankedResort } from './geo.js';
import { esc, figures, formatKm, formatTravel } from './list.js';
import { clockSvg } from './marker.js';
import { DIFFICULTY_COLOUR, DIFFICULTY_LABEL, groupLifts, groupSlopes, itemColour, resortHash, resortIdFromHash } from './resort.js';

const SRC_POINTS = 'resort-items';
const SRC_LINES = 'resort-geometry';
const LAYERS = ['resort-lines', 'resort-lines-casing', 'resort-points', 'resort-pois'];
const STATUS_LABEL: Record<ItemStatus, string> = { open: 'open', closed: 'closed', unknown: 'no info' };

export interface ResortViewDeps {
  map: maplibregl.Map;
  all: () => RankedResort[];
  onSelect: (fn: (id: string) => void) => void;
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(path, { cache: 'no-cache' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

function whenStyleReady(map: maplibregl.Map): Promise<void> {
  return map.isStyleLoaded() ? Promise.resolve() : new Promise((res) => map.once('style.load', () => res()));
}

function clearLayers(map: maplibregl.Map): void {
  for (const l of LAYERS) if (map.getLayer(l)) map.removeLayer(l);
  for (const s of [SRC_POINTS, SRC_LINES]) if (map.getSource(s)) map.removeSource(s);
}

function statusDot(s: ItemStatus): string {
  return `<i class="st" style="background:${itemColour(s)}" title="${STATUS_LABEL[s]}"></i>`;
}

function renderPanel(r: RankedResort, d: ResortDetail | null): string {
  const lifts = d ? groupLifts(d.lifts) : {};
  const slopes = d ? groupSlopes(d.slopes) : {};
  const liftsOpen = d?.lifts.filter((l) => l.status === 'open').length ?? 0;
  const restaurants = d?.pois.filter((p) => p.kind === 'restaurant').length ?? 0;
  const stays = d?.pois.filter((p) => p.kind === 'accommodation').length ?? 0;
  const km = r.kmByDifficulty;
  return `<div class="resort">
    <button type="button" class="link" id="r-back">← All resorts</button>
    <div class="resort-head">${clockSvg(r.status.share, r.status.colour, 44)}
      <div><h2>${esc(r.name)}</h2><div class="sub">${esc([r.region, formatKm(r.distanceKm)].filter(Boolean).join(' · '))}</div></div></div>
    <p>${esc(figures(r))}</p>
    ${r.travel !== undefined ? `<p class="travel">🚆 ${esc(formatTravel(r, true))}</p>` : ''}
    <div class="facts">
      <div class="fact"><b>${r.topAltitude ? `${r.topAltitude} m` : '–'}</b><span>top lift</span></div>
      <div class="fact"><b>${r.status.kmTotal || Math.round(km.blue + km.red + km.black) || '–'}</b><span>km slopes</span></div>
      <div class="fact"><b>${r.liftsTotal || d?.lifts.length || '–'}</b><span>lifts</span></div>
    </div>
    ${r.openingDates.length || r.notes.length ? `<h3>Season</h3>${[...r.notes, ...r.openingDates].map((l) => `<p>${esc(l)}</p>`).join('')}` : ''}
    ${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener">Official Magic Pass page ↗</a></p>` : ''}
    ${restaurants || stays ? `<h3>Show on map</h3><div class="toggles">
      ${restaurants ? `<button type="button" class="chip" data-poi="restaurant" aria-pressed="false">Restaurants (${restaurants})</button>` : ''}
      ${stays ? `<button type="button" class="chip" data-poi="accommodation" aria-pressed="false">Places to stay (${stays})</button>` : ''}</div>` : ''}
    ${d && d.lifts.length ? `<h3>Lifts · ${liftsOpen}/${d.lifts.length} open (live)</h3>
      ${Object.entries(lifts).map(([type, ls]) => `<details ${ls.some((l) => l.status === 'open') ? 'open' : ''}><summary>${esc(type)} (${ls.length})</summary><ul class="items">
        ${ls.map((l) => `<li>${statusDot(l.status)}${esc(l.name)}<span class="meta">${[l.capacity ? `${l.capacity} seats` : '', l.elevationMin && l.elevationMax ? `${Math.round(l.elevationMin)}–${Math.round(l.elevationMax)} m` : ''].filter(Boolean).join(' · ')}</span></li>`).join('')}
      </ul></details>`).join('')}` : ''}
    ${d && d.slopes.length ? `<h3>Slopes</h3>
      ${Object.entries(slopes).map(([diff, ss]) => `<details><summary><i class="diff" style="display:inline-block;vertical-align:-1px;background:${DIFFICULTY_COLOUR[diff as keyof typeof DIFFICULTY_COLOUR]}"></i> ${DIFFICULTY_LABEL[diff as keyof typeof DIFFICULTY_LABEL]} (${ss.length})</summary><ul class="items">
        ${ss.map((s) => `<li>${statusDot(s.status)}${esc(s.name)}<span class="meta">${s.lengthKm ? `${s.lengthKm} km` : ''}</span></li>`).join('')}
      </ul></details>`).join('')}` : ''}
    ${d ? '' : '<p class="summary">No lift or slope details available for this resort.</p>'}
  </div>`;
}

export function initResortView(deps: ResortViewDeps): void {
  const { map } = deps;
  const listView = document.getElementById('list-view')!;
  const view = document.getElementById('resort-view')!;
  const filters = document.getElementById('filters')!;
  let current: string | null = null;
  let overview: { center: maplibregl.LngLatLike; zoom: number } | null = null;

  const close = () => {
    if (current !== null && overview) map.easeTo({ ...overview, duration: 600 });
    overview = null;
    current = null;
    view.hidden = true;
    view.innerHTML = '';
    listView.hidden = false;
    clearLayers(map);
  };

  const open = async (id: string, push: boolean) => {
    const r = deps.all().find((x) => x.id === id);
    if (!r) return close();
    if (current === null) overview = { center: map.getCenter(), zoom: map.getZoom() };
    current = id;
    // pushState (not location.hash =) so opening doesn't also fire popstate
    if (push) history.pushState({ resort: id }, '', `${location.pathname}${location.search}${resortHash(id)}`);
    filters.hidden = true;
    document.getElementById('filter-toggle')!.setAttribute('aria-expanded', 'false');
    listView.hidden = true;
    view.hidden = false;
    view.innerHTML = renderPanel(r, null);
    document.getElementById('panel')!.scrollTop = 0;

    const [detail, geometry] = await Promise.all([
      getJson<ResortDetail>(`./data/resorts/${encodeURIComponent(id)}.json`),
      getJson<GeoJSON.FeatureCollection>(`./data/geometry/${encodeURIComponent(id)}.geojson`),
    ]);
    if (current !== id) return;
    view.innerHTML = renderPanel(r, detail);
    wirePanel();
    await whenStyleReady(map);
    if (current !== id) return;
    drawItems(detail, geometry);
    fit(r, detail);
  };

  const wirePanel = () => {
    view.querySelector('#r-back')!.addEventListener('click', () => {
      history.pushState({}, '', `${location.pathname}${location.search}`);
      close();
    });
    view.querySelectorAll<HTMLButtonElement>('[data-poi]').forEach((b) =>
      b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on));
        const shown = [...view.querySelectorAll<HTMLButtonElement>('[data-poi][aria-pressed="true"]')].map((x) => x.dataset.poi!);
        if (map.getLayer('resort-pois')) map.setFilter('resort-pois', ['in', ['get', 'kind'], ['literal', shown]]);
      }),
    );
  };

  const drawItems = (d: ResortDetail | null, geometry: GeoJSON.FeatureCollection | null) => {
    clearLayers(map);
    if (!d) return;
    const withLine = new Set((geometry?.features ?? []).map((f) => String(f.properties?.itemId)));
    const statusById = new Map<string, ItemStatus>([...d.lifts, ...d.slopes].map((x) => [x.id, x.status]));
    const features: GeoJSON.Feature[] = [
      ...d.lifts.map((l) => point(l.lng, l.lat, { id: l.id, name: l.name, kind: 'lift', colour: itemColour(l.status) })),
      ...(d.slopes.filter((s) => !withLine.has(s.id)).map((s) => point(s.lng, s.lat, { id: s.id, name: s.name, kind: 'slope', colour: itemColour(s.status) }))),
      ...d.pois.map((p) => point(p.lng, p.lat, { id: p.id, name: p.name, kind: p.kind, colour: p.kind === 'restaurant' ? '#8b5a2b' : '#6a4fb3' })),
    ];
    map.addSource(SRC_POINTS, { type: 'geojson', data: { type: 'FeatureCollection', features } });
    if (geometry) {
      const lines: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: geometry.features.map((f) => ({
          ...f,
          properties: { ...f.properties, colour: itemColour(statusById.get(String(f.properties?.itemId)) ?? 'unknown') },
        })),
      };
      map.addSource(SRC_LINES, { type: 'geojson', data: lines });
      map.addLayer({ id: 'resort-lines-casing', type: 'line', source: SRC_LINES, paint: { 'line-color': '#fff', 'line-width': 6 } });
      map.addLayer({ id: 'resort-lines', type: 'line', source: SRC_LINES, paint: { 'line-color': ['get', 'colour'], 'line-width': 3 } });
    }
    map.addLayer({
      id: 'resort-points', type: 'circle', source: SRC_POINTS, filter: ['in', ['get', 'kind'], ['literal', ['lift', 'slope']]],
      paint: {
        'circle-color': ['get', 'colour'], 'circle-radius': ['case', ['==', ['get', 'kind'], 'lift'], 6, 4],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
      },
    });
    map.addLayer({
      id: 'resort-pois', type: 'circle', source: SRC_POINTS, filter: ['in', ['get', 'kind'], ['literal', []]],
      paint: { 'circle-color': ['get', 'colour'], 'circle-radius': 5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 },
    });
  };

  const fit = (r: RankedResort, d: ResortDetail | null) => {
    const pts = d ? [...d.lifts, ...d.slopes].map((x) => [x.lng, x.lat] as [number, number]) : [];
    if (pts.length > 1) {
      const lngs = pts.map((p) => p[0]);
      const lats = pts.map((p) => p[1]);
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 50, maxZoom: 14 });
    } else if (r.lat !== null && r.lng !== null) {
      map.flyTo({ center: [r.lng, r.lat], zoom: 12 });
    }
  };

  deps.onSelect((id) => void open(id, true));
  window.addEventListener('popstate', () => {
    const id = resortIdFromHash(location.hash);
    if (id) void open(id, false);
    else close();
  });
  const initial = resortIdFromHash(location.hash);
  if (initial) void open(initial, false);
}

function point(lng: number, lat: number, properties: Record<string, string>): GeoJSON.Feature {
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties };
}
