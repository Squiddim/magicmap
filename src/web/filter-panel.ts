import type { Size } from '../shared/types.js';
import {
  activeFilterCount, applyFilters, DEFAULT_FILTERS, effectiveFilters, EXTRAS, filtersFromQuery, filtersToQuery, regionParts, SIZES, SLOPES,
  type ExtraKey, type FilterState, type SlopeColour,
} from './filters.js';
import type { RankedResort } from './geo.js';
import { esc } from './list.js';

const SIZE_LABEL: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
const SLOPE_LABEL: Record<SlopeColour, string> = { blue: 'Blue', red: 'Red', black: 'Black' };
const EXTRA_LABEL: Record<ExtraKey, string> = {
  snowpark: 'Snowpark', sledging: 'Sledging', crossCountry: 'Cross-country', snowshoe: 'Snowshoe trails', kids: 'Kid-friendly',
};
const ALTITUDES = [0, 1500, 1800, 2000, 2200, 2500, 3000];

export interface FilterPanelDeps {
  all: () => RankedResort[];
  hasLocation: () => boolean;
  setFilter: (fn: (rs: RankedResort[]) => RankedResort[]) => void;
}

export function initFilterPanel(deps: FilterPanelDeps): void {
  const section = document.getElementById('filters')!;
  const toggle = document.getElementById('filter-toggle')!;
  const count = document.getElementById('filter-count')!;
  let state: FilterState = filtersFromQuery(location.search);

  const apply = () => {
    // keep params that aren't filters (e.g. sort order)
    const sort = new URLSearchParams(location.search).get('sort');
    const q = [filtersToQuery(state), sort ? `sort=${encodeURIComponent(sort)}` : ''].filter(Boolean).join('&');
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
    const n = activeFilterCount(state);
    count.textContent = n ? String(n) : '';
    deps.setFilter((rs) => applyFilters(rs, effectiveFilters(state, deps.hasLocation())));
  };

  const chip = (group: string, value: string, label: string, on: boolean) =>
    `<button type="button" class="chip" data-group="${group}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;

  const render = () => {
    const regions = [...new Set(deps.all().flatMap((r) => regionParts(r.region)))].sort((a, b) => a.localeCompare(b, 'de'));
    const located = deps.hasLocation();
    const dist = state.maxDistanceKm ?? 0;
    section.innerHTML = `
      <h3>Status</h3>
      <div class="chips">${chip('open', '1', 'Open now only', state.openOnly)}</div>
      <h3>Distance</h3>
      ${located
        ? `<div class="range"><input id="f-dist" type="range" min="0" max="200" step="10" value="${dist}" aria-label="Maximum distance">
           <span id="f-dist-label">${dist ? `≤ ${dist} km` : 'any'}</span></div>`
        : `<p class="summary" style="margin:0">Share your location (⦿) to filter by distance.</p>`}
      <h3>Top altitude</h3>
      <div class="range"><input id="f-alt" type="range" min="0" max="${ALTITUDES.length - 1}" step="1"
        value="${Math.max(0, ALTITUDES.indexOf(state.minTopAltitude ?? 0))}" aria-label="Minimum top altitude">
        <span id="f-alt-label">${state.minTopAltitude ? `≥ ${state.minTopAltitude} m` : 'any'}</span></div>
      <h3>Slopes</h3>
      <div class="chips">${SLOPES.map((s) => chip('slope', s, SLOPE_LABEL[s], state.slopes.includes(s))).join('')}</div>
      <h3>Size</h3>
      <div class="chips">${SIZES.map((s) => chip('size', s, SIZE_LABEL[s], state.sizes.includes(s))).join('')}</div>
      <h3>Must have</h3>
      <div class="chips">${EXTRAS.map((x) => chip('extra', x, EXTRA_LABEL[x], state.extras.includes(x))).join('')}</div>
      <h3>Region</h3>
      <div class="chips">${regions.map((r) => chip('region', r, r, state.regions.includes(r))).join('')}</div>
      <div class="filters-foot"><button type="button" class="link" id="f-reset">Reset filters</button>
        <button type="button" class="link" id="f-close">Done</button></div>`;

    section.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) =>
      b.addEventListener('click', () => {
        const { group, value } = b.dataset as { group: string; value: string };
        const flip = <T extends string>(list: T[]) => (list.includes(value as T) ? list.filter((v) => v !== value) : [...list, value as T]);
        if (group === 'open') state = { ...state, openOnly: !state.openOnly };
        if (group === 'slope') state = { ...state, slopes: flip(state.slopes) };
        if (group === 'size') state = { ...state, sizes: flip(state.sizes) };
        if (group === 'extra') state = { ...state, extras: flip(state.extras) };
        if (group === 'region') state = { ...state, regions: flip(state.regions) };
        b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        apply();
      }),
    );
    const distInput = section.querySelector<HTMLInputElement>('#f-dist');
    distInput?.addEventListener('input', () => {
      const v = Number(distInput.value);
      state = { ...state, maxDistanceKm: v > 0 ? v : null };
      section.querySelector('#f-dist-label')!.textContent = v ? `≤ ${v} km` : 'any';
      apply();
    });
    const altInput = section.querySelector<HTMLInputElement>('#f-alt')!;
    altInput.addEventListener('input', () => {
      const v = ALTITUDES[Number(altInput.value)] ?? 0;
      state = { ...state, minTopAltitude: v > 0 ? v : null };
      section.querySelector('#f-alt-label')!.textContent = v ? `≥ ${v} m` : 'any';
      apply();
    });
    section.querySelector('#f-reset')!.addEventListener('click', () => {
      state = { ...DEFAULT_FILTERS };
      render();
      apply();
    });
    section.querySelector('#f-close')!.addEventListener('click', () => setOpen(false));
  };

  const setOpen = (open: boolean) => {
    section.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      render();
      document.getElementById('panel')!.scrollTop = 0;
    }
  };

  toggle.addEventListener('click', () => setOpen(section.hasAttribute('hidden')));
  document.addEventListener('location-changed', () => {
    if (!section.hasAttribute('hidden')) render();
    apply();
  });
  apply();
}
