import { computeShare } from '../shared/share.js';
import type {
  Difficulty, ItemStatus, Lift, Poi, Resort, ResortDetail, ResortsFile, ResortStatus, Slope, StatusFile,
} from '../shared/types.js';
import type { MapItem } from './sources/mapstate.js';
import type { StationEntry } from './sources/stations.js';

const POI_RADIUS_KM = 5;
const DIFFICULTY: Record<number, Difficulty> = { 1: 'novice', 2: 'easy', 3: 'intermediate', 4: 'advanced', 5: 'route' };

function ascii(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function slugify(name: string): string {
  return ascii(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function normaliseName(name: string): string {
  return ascii(name).replace(/[^a-z0-9]/g, '');
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface MergeResult {
  resorts: ResortsFile;
  status: StatusFile;
  details: ResortDetail[];
  unmatched: string[];
}

/** Joins the stations page (status, facts) with map items (coords, lifts, slopes, POIs) and realtime item status. */
export function merge(
  stations: StationEntry[],
  items: MapItem[],
  realtime: Map<string, ItemStatus>,
  aliases: Record<string, string>,
  now: Date,
): MergeResult {
  const updatedAt = now.toISOString();
  const destinations = items.filter((i) => i.family === 'destinations');
  const destByName = new Map(destinations.map((d) => [normaliseName(d.name), d]));

  const itemsByDest = new Map<string, MapItem[]>();
  const destUuidByName = new Map(destinations.map((d) => [d.name, d.uuid]));
  for (const it of items) {
    if (it.family === 'destinations') continue;
    const keys = new Set(it.destinationUuids);
    for (const rn of it.resortNames) {
      const u = destUuidByName.get(rn);
      if (u) keys.add(u);
    }
    for (const k of keys) {
      const list = itemsByDest.get(k) ?? [];
      list.push(it);
      itemsByDest.set(k, list);
    }
  }

  // POIs not linked to any destination go to the nearest destination within POI_RADIUS_KM.
  const isPoi = (i: MapItem) => i.family === 'restaurants' || i.family === 'accommodations';
  const destUuids = new Set(destinations.map((d) => d.uuid));
  for (const p of items.filter((i) => isPoi(i) && !i.destinationUuids.some((u) => destUuids.has(u)))) {
    let best: MapItem | null = null;
    let bestKm = POI_RADIUS_KM;
    for (const d of destinations) {
      const km = distanceKm(p, d);
      if (km <= bestKm) { best = d; bestKm = km; }
    }
    if (best) {
      const list = itemsByDest.get(best.uuid) ?? [];
      list.push(p);
      itemsByDest.set(best.uuid, list);
    }
  }

  const resorts: Resort[] = [];
  const statuses: ResortStatus[] = [];
  const details: ResortDetail[] = [];
  const unmatched: string[] = [];
  const usedIds = new Set<string>();

  for (const st of stations) {
    const dest = destByName.get(normaliseName(aliases[st.name] ?? st.name)) ?? null;
    if (!dest) unmatched.push(st.name);
    let id = slugify(st.name) || 'resort';
    for (let n = 2; usedIds.has(id); n++) id = `${slugify(st.name)}-${n}`;
    usedIds.add(id);

    const own = dest ? itemsByDest.get(dest.uuid) ?? [] : [];
    const liftItems = own.filter((i) => i.family === 'ski_lift');
    const slopeItems = own.filter((i) => i.family === 'ski_trail');
    const status = (i: MapItem): ItemStatus => realtime.get(i.uuid) ?? 'unknown';

    const km = { blue: 0, red: 0, black: 0 };
    for (const s of slopeItems) {
      const len = s.lengthKm ?? 0;
      if (s.difficultyCode === 2) km.blue += len;
      else if (s.difficultyCode === 3) km.red += len;
      else if (s.difficultyCode === 4) km.black += len;
    }
    const tops = liftItems.map((l) => l.elevationMax).filter((e): e is number => e !== null);
    const hasCategory = (c: string) => own.some((i) => i.categories.includes(c));

    resorts.push({
      id,
      name: st.name,
      region: st.region,
      lat: dest?.lat ?? null,
      lng: dest?.lng ?? null,
      size: st.size,
      kmByDifficulty: { blue: round1(km.blue), red: round1(km.red), black: round1(km.black) },
      liftsTotal: st.liftsTotal,
      topAltitude: tops.length ? Math.round(Math.max(...tops)) : null,
      extras: {
        snowpark: st.extras.snowpark,
        kids: st.extras.kids,
        sledging: st.extras.sledging || hasCategory('Sledging'),
        snowshoe: hasCategory('Snowshoeing'),
        crossCountry: own.some((i) => i.family === 'nordic_ski_trail') || hasCategory('Cross country skiing'),
      },
      openingDates: st.openingDates,
      notes: st.notes,
      url: st.url,
    });

    statuses.push({
      id,
      flaggedOpen: st.flaggedOpen,
      liftsOpen: st.liftsOpen,
      liftsTotal: st.liftsTotal,
      kmOpen: st.kmOpen,
      kmTotal: st.kmTotal,
      ...computeShare(st),
    });

    const lifts: Lift[] = liftItems.map((l) => ({
      id: l.uuid, name: l.name, type: l.lift?.type ?? 'Lift', capacity: l.lift?.capacity ?? null,
      elevationMin: l.elevationMin, elevationMax: l.elevationMax, lat: l.lat, lng: l.lng, status: status(l),
    }));
    const slopes: Slope[] = slopeItems.map((s) => ({
      id: s.uuid, name: s.name, difficulty: s.difficultyCode !== null ? DIFFICULTY[s.difficultyCode] ?? null : null,
      lengthKm: s.lengthKm, lat: s.lat, lng: s.lng, status: status(s),
    }));
    const pois: Poi[] = own.filter(isPoi).map((p) => ({
      id: p.uuid, name: p.name, kind: p.family === 'restaurants' ? 'restaurant' : 'accommodation', lat: p.lat, lng: p.lng,
    }));
    details.push({ id, lifts, slopes, pois, updatedAt });
  }

  return {
    resorts: { updatedAt, resorts },
    status: { updatedAt, resorts: statuses },
    details,
    unmatched,
  };
}
