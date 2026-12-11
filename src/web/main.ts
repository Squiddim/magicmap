import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import { MAGICPASS_BBOX, type ResortsFile, type StatusFile } from '../shared/types.js';
import { locate, SORT_MODES, sortResorts, type LatLng, type RankedResort, type SortMode } from './geo.js';
import { renderList } from './list.js';
import { clockSvg } from './marker.js';
import { resortIdFromHash } from './resort.js';
import { isStale } from './stale.js';
import { searchPlaces, TravelTimes, type Place } from './transit.js';
import { applyTheme, basemapUrl, sameBasemap, isThemeChoice, resolveTheme, saveChoice, storedChoice, THEME_CHOICES, THEME_LABEL, tintStyle, type Theme, type ThemeChoice } from './theme.js';

const POLL_MS = 3 * 60_000;

interface State {
  resorts: ResortsFile | null;
  status: StatusFile | null;
  /** The start point: the user's location or a place they picked. */
  here: LatLng | null;
  hereName: string | null;
  sort: SortMode;
}
const START_KEY = 'magicmap-start';
const isSort = (v: unknown): v is SortMode => SORT_MODES.includes(v as SortMode);
const sortParam = new URLSearchParams(location.search).get('sort');
const state: State = { resorts: null, status: null, here: null, hereName: null, sort: isSort(sortParam) ? sortParam : 'time' };

let renderQueued = false;
function scheduleRender(): void {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}
const travel = new TravelTimes(scheduleRender);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [w, s, e, n] = MAGICPASS_BBOX;

// Vite doesn't follow MapLibre's import.meta.url worker lookup; hand it the bundled worker file.
maplibregl.setWorkerUrl(workerUrl);

export const map = new maplibregl.Map({
  container: 'map',
  bounds: [[w, s], [e, n]],
  fitBoundsOptions: { padding: 20 },
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

// --- theme ---------------------------------------------------------------
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let themeChoice: ThemeChoice = storedChoice();
let mapTheme: Theme | null = null;

/** Our own overlays (resort lifts/slopes/POIs) use sources named `resort-…`; keep them across basemap swaps. */
const isOurs = (sourceId: unknown) => typeof sourceId === 'string' && sourceId.startsWith('resort-');

function setBasemap(theme: Theme): void {
  if (mapTheme !== null && sameBasemap(mapTheme, theme)) return;
  mapTheme = theme;
  map.setStyle(basemapUrl(theme), {
    diff: false,
    transformStyle: (prev, next) => {
      const keepSources = prev ? Object.fromEntries(Object.entries(prev.sources).filter(([id]) => isOurs(id))) : {};
      const keepLayers = prev ? prev.layers.filter((l) => 'source' in l && isOurs(l.source)) : [];
      const tinted = tintStyle(next, theme);
      return { ...tinted, sources: { ...tinted.sources, ...keepSources }, layers: [...tinted.layers, ...keepLayers] };
    },
  });
}

function updateTheme(): void {
  const theme = resolveTheme(themeChoice, darkQuery.matches);
  applyTheme(theme);
  setBasemap(theme);
}

function initThemePicker(): void {
  const sel = $<HTMLSelectElement>('theme');
  const opt = (c: ThemeChoice) => `<option value="${c}">${THEME_LABEL[c]}</option>`;
  sel.innerHTML = THEME_CHOICES.map(opt).join('');
  sel.value = themeChoice;
  sel.addEventListener('change', () => {
    if (!isThemeChoice(sel.value)) return;
    themeChoice = sel.value;
    saveChoice(themeChoice);
    updateTheme();
  });
  darkQuery.addEventListener('change', () => {
    if (themeChoice === 'system') updateTheme();
  });
}

updateTheme();
initThemePicker();

const markers = new Map<string, maplibregl.Marker>();
let hereMarker: maplibregl.Marker | null = null;
let selectHandler: (id: string) => void = () => {};

/** Called by the drill-down module to take over selection. */
export function onSelect(fn: (id: string) => void): void {
  selectHandler = fn;
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(path, { cache: 'no-cache' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** All resorts joined with status, ranked by distance (or name). */
export function ranked(): RankedResort[] {
  if (!state.resorts || !state.status) return [];
  const byId = new Map(state.status.resorts.map((x) => [x.id, x]));
  const joined = state.resorts.resorts.flatMap((r) => {
    const st = byId.get(r.id);
    return st ? [{ ...r, status: st }] : [];
  });
  return sortResorts(joined, state.here, state.sort, (id) => travel.get(id));
}

/** Travel times are only fetched for resorts that are open, nearest first. */
function requestTravelTimes(): void {
  if (!state.here) return;
  const targets = sortResorts(
    ranked().filter((r) => r.status.colour !== 'red'),
    state.here,
    'distance',
  ).flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng }] : []));
  void travel.request(targets);
}

type Filter = (rs: RankedResort[]) => RankedResort[];
let filter: Filter = (rs) => rs;
export function setFilter(f: Filter): void {
  filter = f;
  render();
}
export function hasLocation(): boolean {
  return state.here !== null;
}
export function allResorts(): RankedResort[] {
  return ranked();
}

function renderMarkers(visible: RankedResort[]): void {
  const keep = new Set<string>();
  for (const r of visible) {
    if (r.lat === null || r.lng === null) continue;
    keep.add(r.id);
    const html = clockSvg(r.status.share, r.status.colour, 28);
    let m = markers.get(r.id);
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'resort-marker';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectHandler(r.id);
      });
      m = new maplibregl.Marker({ element: el }).setLngLat([r.lng, r.lat]).addTo(map);
      markers.set(r.id, m);
    }
    const el = m.getElement();
    if (el.dataset.svg !== html) {
      el.innerHTML = html;
      el.dataset.svg = html;
    }
    el.title = r.name;
    el.setAttribute('aria-label', r.name);
  }
  for (const [id, m] of markers) {
    if (!keep.has(id)) {
      m.remove();
      markers.delete(id);
    }
  }
}

function renderStale(): void {
  const banner = $('stale');
  const asOf = $('as-of');
  const upd = state.status?.updatedAt;
  if (!upd) {
    asOf.textContent = '';
    banner.hidden = false;
    banner.textContent = 'No status data yet — try again in a few minutes.';
    return;
  }
  const time = new Date(upd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  asOf.textContent = `as of ${time}`;
  const stale = isStale(upd, new Date());
  banner.hidden = !stale;
  if (stale) banner.textContent = `Status may be out of date — last update ${new Date(upd).toLocaleString()}.`;
}

export function render(): void {
  const all = ranked();
  const visible = filter(all);
  renderMarkers(visible);
  const open = visible.filter((r) => r.status.colour !== 'red').length;
  const order = !state.here || state.sort === 'name' ? '' : state.sort === 'time' ? `, fastest by public transport first (leaving ${travel.label})` : ', nearest first';
  $('list-summary').textContent = all.length
    ? `${open} of ${visible.length} resorts open${visible.length < all.length ? ` (filtered from ${all.length})` : ''}${order}`
    : '';
  renderList($('list'), visible, (id) => selectHandler(id));
  renderStale();
}

async function refreshStatus(): Promise<void> {
  const st = await getJson<StatusFile>('./data/status.json');
  if (st) state.status = st;
  render();
  requestTravelTimes();
}

function showHere(here: LatLng): void {
  hereMarker?.remove();
  const el = document.createElement('div');
  el.className = 'here-marker';
  hereMarker = new maplibregl.Marker({ element: el }).setLngLat([here.lng, here.lat]).addTo(map);
}

function setStart(here: LatLng | null, name: string | null, fly: boolean): void {
  state.here = here;
  state.hereName = name;
  $<HTMLInputElement>('start').value = name ?? '';
  if (here) {
    showHere(here);
    if (fly) map.flyTo({ center: [here.lng, here.lat], zoom: 8.5 });
  } else {
    hereMarker?.remove();
    hereMarker = null;
  }
  travel.setStart(here);
  render();
  requestTravelTimes();
  document.dispatchEvent(new CustomEvent('location-changed'));
}

/** A start point the user picked (search or map), remembered for next visit. */
function pickStart(p: Place, fly = true): void {
  try {
    localStorage.setItem(START_KEY, JSON.stringify(p));
  } catch {
    // ignore
  }
  setStart({ lat: p.lat, lng: p.lng }, p.name, fly);
}

function storedStart(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(START_KEY) ?? 'null') as Place | null;
    return p && typeof p.lat === 'number' && typeof p.lng === 'number' && typeof p.name === 'string' ? p : null;
  } catch {
    return null;
  }
}

export async function useLocation(fly = true): Promise<void> {
  try {
    localStorage.removeItem(START_KEY);
  } catch {
    // ignore
  }
  const here = await locate();
  setStart(here, here ? 'My location' : null, fly);
}

function initStartPicker(): void {
  const input = $<HTMLInputElement>('start');
  const list = $<HTMLDataListElement>('start-options');
  let places: Place[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  const choose = (value: string) => {
    const p = places.find((x) => x.name === value) ?? (value.trim() ? places[0] : undefined);
    if (p) {
      pickStart(p);
      input.blur();
    }
  };
  input.addEventListener('input', () => {
    // picking a datalist option fires input with the exact name
    if (places.some((p) => p.name === input.value)) return choose(input.value);
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      const found = await searchPlaces(input.value);
      if (mine !== seq) return;
      places = found;
      list.innerHTML = found.map((p) => `<option value="${p.name.replace(/"/g, '&quot;')}"></option>`).join('');
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') choose(input.value);
    if (e.key === 'Escape') {
      input.value = state.hereName ?? '';
      input.blur();
    }
  });
  input.addEventListener('blur', () => {
    if (!input.value.trim()) input.value = state.hereName ?? '';
  });
  const sort = $<HTMLSelectElement>('sort');
  sort.value = state.sort;
  sort.addEventListener('change', () => {
    if (!isSort(sort.value)) return;
    state.sort = sort.value;
    const q = new URLSearchParams(location.search);
    if (state.sort === 'time') q.delete('sort');
    else q.set('sort', state.sort);
    const qs = q.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
    render();
  });
  // right-click (or long-press on touch) on the map sets the start point there
  map.on('contextmenu', (e) => pickStart({ name: 'Point on map', lat: e.lngLat.lat, lng: e.lngLat.lng }, false));
}

export async function start(): Promise<void> {
  const [resorts, status] = await Promise.all([
    getJson<ResortsFile>('./data/resorts.json'),
    getJson<StatusFile>('./data/status.json'),
  ]);
  state.resorts = resorts;
  state.status = status;
  render();
  initStartPicker();
  $('locate').addEventListener('click', () => void useLocation());
  setInterval(() => void refreshStatus(), POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshStatus();
  });
  const saved = storedStart();
  if (saved) setStart({ lat: saved.lat, lng: saved.lng }, saved.name, !resortIdFromHash(location.hash));
  else void useLocation(!resortIdFromHash(location.hash));
}
