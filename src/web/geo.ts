import type { Resort, ResortStatus } from '../shared/types.js';
import type { TravelResult } from './transit.js';

export interface LatLng { lat: number; lng: number }
/** travel: public-transport time from the start point; null = no connection, undefined = not known (yet). */
export type RankedResort = Resort & { status: ResortStatus; distanceKm: number | null; travel?: TravelResult };
export type SortMode = 'time' | 'distance' | 'name';
export const SORT_MODES: SortMode[] = ['time', 'distance', 'name'];

export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Adds distanceKm and travel. Without a start point: alphabetical. With one: by travel time (resorts
 * without a known time follow, nearest first), by distance (unknown coords last), or by name.
 */
export function sortResorts(
  rs: Array<Resort & { status: ResortStatus }>,
  here: LatLng | null,
  mode: SortMode = 'distance',
  travel: (id: string) => TravelResult | undefined = () => undefined,
): RankedResort[] {
  const byName = (a: RankedResort, b: RankedResort) => a.name.localeCompare(b.name, 'de');
  const byDistance = (a: RankedResort, b: RankedResort) => {
    if (a.distanceKm === null && b.distanceKm === null) return byName(a, b);
    if (a.distanceKm === null) return 1;
    if (b.distanceKm === null) return -1;
    return a.distanceKm - b.distanceKm;
  };
  const ranked: RankedResort[] = rs.map((r) => ({
    ...r,
    distanceKm: here && r.lat !== null && r.lng !== null ? haversineKm(here, { lat: r.lat, lng: r.lng }) : null,
    travel: here ? travel(r.id) : undefined,
  }));
  if (!here || mode === 'name') return ranked.sort(byName);
  if (mode === 'distance') return ranked.sort(byDistance);
  return ranked.sort((a, b) => {
    const ta = a.travel?.minutes;
    const tb = b.travel?.minutes;
    if (ta !== undefined && tb !== undefined) return ta - tb || byDistance(a, b);
    if (ta !== undefined) return -1;
    if (tb !== undefined) return 1;
    return byDistance(a, b);
  });
}

/** Browser location, or null when denied, unavailable or after 8 s. */
export function locate(): Promise<LatLng | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 10 * 60_000 },
    );
  });
}
