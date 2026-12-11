import type { Resort, ResortStatus } from '../shared/types.js';

export interface LatLng { lat: number; lng: number }
export type RankedResort = Resort & { status: ResortStatus; distanceKm: number | null };

export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Adds distanceKm; sorts by distance when located (unknown coords last), else alphabetically. */
export function sortResorts(rs: Array<Resort & { status: ResortStatus }>, here: LatLng | null): RankedResort[] {
  const byName = (a: RankedResort, b: RankedResort) => a.name.localeCompare(b.name, 'de');
  const ranked = rs.map((r) => ({
    ...r,
    distanceKm: here && r.lat !== null && r.lng !== null ? haversineKm(here, { lat: r.lat, lng: r.lng }) : null,
  }));
  if (!here) return ranked.sort(byName);
  return ranked.sort((a, b) => {
    if (a.distanceKm === null && b.distanceKm === null) return byName(a, b);
    if (a.distanceKm === null) return 1;
    if (b.distanceKm === null) return -1;
    return a.distanceKm - b.distanceKm;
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
