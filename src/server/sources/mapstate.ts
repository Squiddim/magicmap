import { parseNuxtState } from './nuxt.js';

export const MAP_URL = 'https://map.magicpass.ch/en/map?header=no&nav=no';

export interface MapItem {
  uuid: string;
  family: string;
  name: string;
  lat: number;
  lng: number;
  resortNames: string[];
  destinationUuids: string[];
  category: string | null;
  categories: string[];
  difficultyCode: number | null;
  lengthKm: number | null;
  lift: { type: string; capacity: number | null } | null;
  elevationMin: number | null;
  elevationMax: number | null;
}

type Raw = Record<string, any>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Highest point in the Alps (Mont Blanc, 4806 m). Upstream has typos such as 20115 for 2015, so higher values are dropped. */
export const MAX_ELEVATION_M = 4810;
const elevation = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 && n <= MAX_ELEVATION_M ? n : null;
};

/** Items of `pinia.services.active` from the parsed map state. */
export function extractItems(state: unknown): MapItem[] {
  const active = (state as Raw)?.pinia?.services?.active;
  if (!Array.isArray(active)) throw new Error('map state has no services.active list');
  const out: MapItem[] = [];
  for (const r of active as Raw[]) {
    const lat = num(r?._geoloc?.lat);
    const lng = num(r?._geoloc?.lng);
    if (!r?.uuid || lat === null || lng === null) continue;
    const it: Raw = r.itinerary ?? {};
    const lift: Raw | undefined = r.ski?.lift;
    out.push({
      uuid: String(r.uuid),
      family: String(r.family_code ?? r.family ?? ''),
      name: String(r.name ?? ''),
      lat,
      lng,
      resortNames: Array.isArray(r.ski?.resort) ? r.ski.resort.map(String) : [],
      destinationUuids: Array.isArray(r.destination_catalog) ? r.destination_catalog.map((d: Raw) => String(d.uuid)) : [],
      category: typeof r.category === 'string' ? r.category : null,
      categories: Array.isArray(r.categories) ? r.categories.filter((c: unknown) => typeof c === 'string') : [],
      difficultyCode: num(it.difficulty_level_code),
      lengthKm: num(it.distance?.amount),
      lift: lift ? { type: String(lift.type ?? lift.type_code ?? 'Lift'), capacity: num(lift.capacity) } : null,
      elevationMin: elevation(it.elevation_min),
      elevationMax: elevation(it.elevation_max),
    });
  }
  return out;
}

export async function fetchMapState(fetchFn: typeof fetch = fetch): Promise<MapItem[]> {
  const res = await fetchFn(MAP_URL, { headers: { 'User-Agent': 'magicmap/0.1' } });
  if (!res.ok) throw new Error(`GET ${MAP_URL} -> ${res.status}`);
  const items = extractItems(parseNuxtState(await res.text()));
  if (items.length === 0) throw new Error('map state yielded 0 items');
  return items;
}

/** The map site's public Mapbox token (read at runtime so none is kept in this repo). */
export function extractMapboxToken(state: unknown): string {
  const token = (state as Raw)?.pinia?.location?.instance?.mapbox?.public_key;
  if (typeof token !== 'string' || !token.startsWith('pk.')) throw new Error('map state has no Mapbox token');
  return token;
}

export async function fetchMapboxToken(fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn(MAP_URL, { headers: { 'User-Agent': 'magicmap/0.1' } });
  if (!res.ok) throw new Error(`GET ${MAP_URL} -> ${res.status}`);
  return extractMapboxToken(parseNuxtState(await res.text()));
}
