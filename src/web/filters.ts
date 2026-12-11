import type { Extras, Size } from '../shared/types.js';
import type { RankedResort } from './geo.js';

export type SlopeColour = 'blue' | 'red' | 'black';
export type ExtraKey = keyof Extras;

export interface FilterState {
  openOnly: boolean;
  maxDistanceKm: number | null;
  sizes: Size[];
  minTopAltitude: number | null;
  slopes: SlopeColour[];
  extras: ExtraKey[];
  regions: string[];
}

/** Open-only is on by default; `?open=0` turns it off. */
export const DEFAULT_FILTERS: FilterState = {
  openOnly: true, maxDistanceKm: null, sizes: [], minTopAltitude: null, slopes: [], extras: [], regions: [],
};

export const SIZES: Size[] = ['small', 'medium', 'large'];
export const SLOPES: SlopeColour[] = ['blue', 'red', 'black'];
export const EXTRAS: ExtraKey[] = ['snowpark', 'sledging', 'crossCountry', 'snowshoe', 'kids'];

/** "Bern / Vaud" → ["Bern", "Vaud"] */
export function regionParts(region: string | null): string[] {
  return region ? region.split('/').map((p) => p.trim()).filter(Boolean) : [];
}

/** Filters are AND'ed; values within sizes/slopes/regions are OR'ed; extras must all be present. */
export function applyFilters(rs: RankedResort[], f: FilterState): RankedResort[] {
  return rs.filter((r) => {
    if (f.openOnly && r.status.colour === 'red') return false;
    if (f.maxDistanceKm !== null && (r.distanceKm === null || r.distanceKm > f.maxDistanceKm)) return false;
    if (f.sizes.length && (r.size === null || !f.sizes.includes(r.size))) return false;
    if (f.minTopAltitude !== null && (r.topAltitude === null || r.topAltitude < f.minTopAltitude)) return false;
    if (f.slopes.length && !f.slopes.some((s) => r.kmByDifficulty[s] > 0)) return false;
    if (f.extras.length && !f.extras.every((x) => r.extras[x])) return false;
    if (f.regions.length && !regionParts(r.region).some((p) => f.regions.includes(p))) return false;
    return true;
  });
}

/** The distance filter only applies once the user's location is known. */
export function effectiveFilters(f: FilterState, located: boolean): FilterState {
  return located ? f : { ...f, maxDistanceKm: null };
}

/** Filters changed from the defaults (so the default open-only filter doesn't count). */
export function activeFilterCount(f: FilterState): number {
  return [
    !f.openOnly, f.maxDistanceKm !== null, f.sizes.length > 0, f.minTopAltitude !== null,
    f.slopes.length > 0, f.extras.length > 0, f.regions.length > 0,
  ].filter(Boolean).length;
}

export function filtersToQuery(f: FilterState): string {
  const q = new URLSearchParams();
  if (!f.openOnly) q.set('open', '0');
  if (f.maxDistanceKm !== null) q.set('dist', String(f.maxDistanceKm));
  if (f.minTopAltitude !== null) q.set('alt', String(f.minTopAltitude));
  for (const s of f.sizes) q.append('size', s);
  for (const s of f.slopes) q.append('slope', s);
  for (const x of f.extras) q.append('extra', x);
  for (const r of f.regions) q.append('region', r);
  return q.toString();
}

const positive = (v: string | null): number | null => {
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const oneOf = <T extends string>(vals: string[], allowed: readonly T[]): T[] =>
  [...new Set(vals.filter((v): v is T => (allowed as readonly string[]).includes(v)))];

export function filtersFromQuery(query: string): FilterState {
  const q = new URLSearchParams(query);
  return {
    openOnly: q.get('open') !== '0',
    maxDistanceKm: positive(q.get('dist')),
    sizes: oneOf(q.getAll('size'), SIZES),
    minTopAltitude: positive(q.get('alt')),
    slopes: oneOf(q.getAll('slope'), SLOPES),
    extras: oneOf(q.getAll('extra'), EXTRAS),
    regions: [...new Set(q.getAll('region').filter(Boolean))],
  };
}
