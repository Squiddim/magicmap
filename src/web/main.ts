import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import { MAGICPASS_BBOX, type ResortsFile, type StatusFile } from '../shared/types.js';
import { locate, sortResorts, type LatLng, type RankedResort } from './geo.js';
import { renderList } from './list.js';
import { clockSvg } from './marker.js';
import { resortIdFromHash } from './resort.js';
import { isStale } from './stale.js';
import { applyTheme, basemapUrl, sameBasemap, isThemeChoice, resolveTheme, saveChoice, storedChoice, THEME_CHOICES, THEME_LABEL, tintStyle, type Theme, type ThemeChoice } from './theme.js';

const POLL_MS = 3 * 60_000;

interface State {
  resorts: ResortsFile | null;
  status: StatusFile | null;
  here: LatLng | null;
}
const state: State = { resorts: null, status: null, here: null };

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
  const plain: ThemeChoice[] = ['system', 'light', 'dark'];
  const catppuccin = THEME_CHOICES.filter((c) => !plain.includes(c));
  sel.innerHTML = plain.map(opt).join('') + `<optgroup label="Catppuccin">${catppuccin.map(opt).join('')}</optgroup>`;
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
  return sortResorts(joined, state.here);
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
  $('list-summary').textContent = all.length
    ? `${open} of ${visible.length} resorts open${visible.length < all.length ? ` (filtered from ${all.length})` : ''}${state.here ? ', nearest first' : ''}`
    : '';
  renderList($('list'), visible, (id) => selectHandler(id));
  renderStale();
}

async function refreshStatus(): Promise<void> {
  const st = await getJson<StatusFile>('./data/status.json');
  if (st) state.status = st;
  render();
}

function showHere(here: LatLng): void {
  hereMarker?.remove();
  const el = document.createElement('div');
  el.className = 'here-marker';
  hereMarker = new maplibregl.Marker({ element: el }).setLngLat([here.lng, here.lat]).addTo(map);
}

export async function useLocation(fly = true): Promise<void> {
  const here = await locate();
  state.here = here;
  if (here) {
    showHere(here);
    if (fly) map.flyTo({ center: [here.lng, here.lat], zoom: 8.5 });
  }
  render();
  document.dispatchEvent(new CustomEvent('location-changed'));
}

export async function start(): Promise<void> {
  const [resorts, status] = await Promise.all([
    getJson<ResortsFile>('./data/resorts.json'),
    getJson<StatusFile>('./data/status.json'),
  ]);
  state.resorts = resorts;
  state.status = status;
  render();
  $('locate').addEventListener('click', () => void useLocation());
  setInterval(() => void refreshStatus(), POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshStatus();
  });
  void useLocation(!resortIdFromHash(location.hash));
}
