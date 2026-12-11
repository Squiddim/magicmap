import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { merge, normaliseName, slugify } from '../src/server/merge.js';
import type { MapItem } from '../src/server/sources/mapstate.js';
import { extractItems } from '../src/server/sources/mapstate.js';
import { parseNuxtState } from '../src/server/sources/nuxt.js';
import { parseRealtime } from '../src/server/sources/realtime.js';
import type { StationEntry } from '../src/server/sources/stations.js';
import { parseStations } from '../src/server/sources/stations.js';

const NOW = new Date('2026-12-11T12:00:00Z');

function station(name: string, o: Partial<StationEntry> = {}): StationEntry {
  return {
    name, region: 'Valais', openingDates: [], notes: [], liftsOpen: 0, liftsTotal: 0, kmOpen: 0, kmTotal: 0,
    flaggedOpen: false, size: null, difficulties: { blue: false, red: false, black: false },
    extras: { snowpark: false, sledging: false, crossCountry: false, snowshoe: false, kids: false }, url: null, ...o,
  };
}
function item(o: Partial<MapItem> & Pick<MapItem, 'uuid' | 'family' | 'name'>): MapItem {
  return {
    lat: 46.3, lng: 7.4, resortNames: [], destinationUuids: [], category: null, categories: [], difficultyCode: null,
    lengthKm: null, lift: null, elevationMin: null, elevationMax: null, ...o,
  };
}

describe('names', () => {
  it('slugifies', () => {
    expect(slugify('Espace Dent-Blanche (Evolène)')).toBe('espace-dent-blanche-evolene');
    expect(slugify('Leukerbad (Torrent & Gemmi)')).toBe('leukerbad-torrent-gemmi');
  });
  it('normalises for matching', () => {
    expect(normaliseName('Anzère')).toBe(normaliseName('anzere'));
    expect(normaliseName("Prés-d'Orvin")).toBe('presdorvin');
  });
});

describe('merge', () => {
  const dest = item({ uuid: 'D1', family: 'destinations', name: 'Anzère', lat: 46.29, lng: 7.4 });
  const items: MapItem[] = [
    dest,
    item({ uuid: 'L1', family: 'ski_lift', name: 'Pas de Maimbré', destinationUuids: ['D1'], lift: { type: 'Gondola', capacity: 8 }, elevationMin: 1500, elevationMax: 2360 }),
    item({ uuid: 'L2', family: 'ski_lift', name: 'Tsalan', destinationUuids: ['D1'], lift: { type: 'Chairlift', capacity: 4 }, elevationMax: 2100 }),
    item({ uuid: 'S1', family: 'ski_trail', name: 'Blue 1', destinationUuids: ['D1'], difficultyCode: 2, lengthKm: 2.5 }),
    item({ uuid: 'S2', family: 'ski_trail', name: 'Red 1', destinationUuids: ['D1'], difficultyCode: 3, lengthKm: 1.5 }),
    item({ uuid: 'S3', family: 'ski_trail', name: 'Red 2', destinationUuids: ['D1'], difficultyCode: 3, lengthKm: 1 }),
    item({ uuid: 'R1', family: 'activity_routes', name: 'Snowshoe loop', destinationUuids: ['D1'], categories: ['Snowshoeing'] }),
    item({ uuid: 'P1', family: 'restaurants', name: 'Linked hut', destinationUuids: ['D1'] }),
    item({ uuid: 'P2', family: 'accommodations', name: 'Near hotel', lat: 46.3, lng: 7.41 }),
    item({ uuid: 'P3', family: 'restaurants', name: 'Far away', lat: 47.5, lng: 9.5 }),
  ];
  const stations = [
    station('Anzère', { liftsOpen: 5, liftsTotal: 12, kmOpen: 13, kmTotal: 57, flaggedOpen: true, openingDates: ['04.12.2026 – 04.04.2027'], extras: { snowpark: true, sledging: false, crossCountry: false, snowshoe: false, kids: true } }),
  ];
  const realtime = new Map([['L1', 'open' as const], ['S1', 'closed' as const]]);
  const r = merge(stations, items, realtime, {}, NOW);

  it('builds the resort from station + destination + its items', () => {
    expect(r.resorts.updatedAt).toBe(NOW.toISOString());
    expect(r.resorts.resorts[0]).toMatchObject({
      id: 'anzere', name: 'Anzère', region: 'Valais', lat: 46.29, lng: 7.4, liftsTotal: 12, topAltitude: 2360,
      kmByDifficulty: { blue: 2.5, red: 2.5, black: 0 }, openingDates: ['04.12.2026 – 04.04.2027'],
      extras: { snowpark: true, kids: true, snowshoe: true, crossCountry: false, sledging: false },
    });
  });

  it('computes status from the station figures', () => {
    expect(r.status.resorts[0]).toMatchObject({ id: 'anzere', liftsOpen: 5, kmTotal: 57, share: 13 / 57, colour: 'orange' });
  });

  it('builds the drill-down with realtime item status', () => {
    const d = r.details[0]!;
    expect(d.id).toBe('anzere');
    expect(d.lifts.find((l) => l.id === 'L1')).toMatchObject({ type: 'Gondola', capacity: 8, status: 'open' });
    expect(d.lifts.find((l) => l.id === 'L2')!.status).toBe('unknown');
    expect(d.slopes.find((s) => s.id === 'S1')).toMatchObject({ difficulty: 'easy', lengthKm: 2.5, status: 'closed' });
  });

  it('attaches POIs by link or by distance within 5 km', () => {
    expect(r.details[0]!.pois.map((p) => p.id).sort()).toEqual(['P1', 'P2']);
  });

  it('uses aliases to match differing names', () => {
    const a = merge([station('Anzère Ski')], items, new Map(), { 'Anzère Ski': 'Anzère' }, NOW);
    expect(a.unmatched).toEqual([]);
    expect(a.resorts.resorts[0]!.lat).toBe(46.29);
  });

  it('keeps unmatched resorts without coordinates and reports them', () => {
    const u = merge([station('Nowhere', { flaggedOpen: false })], items, new Map(), {}, NOW);
    expect(u.resorts.resorts[0]).toMatchObject({ id: 'nowhere', lat: null, lng: null, topAltitude: null });
    expect(u.status.resorts[0]!.colour).toBe('red');
    expect(u.details[0]!.lifts).toEqual([]);
    expect(u.unmatched).toEqual(['Nowhere']);
  });
});

describe('merge on real fixtures', () => {
  const stations = parseStations(readFileSync(new URL('./fixtures/stations.html', import.meta.url), 'utf8'));
  const items = extractItems(parseNuxtState(readFileSync(new URL('./fixtures/map.html', import.meta.url), 'utf8')));
  const rt = parseRealtime(JSON.parse(readFileSync(new URL('./fixtures/realtime.json', import.meta.url), 'utf8')));
  const r = merge(stations, items, rt, {}, NOW);

  it('matches every resort', () => {
    expect(r.unmatched).toEqual([]);
    expect(r.resorts.resorts).toHaveLength(95);
    expect(new Set(r.resorts.resorts.map((x) => x.id)).size).toBe(95);
  });

  it('gives Grimentz-Zinal lifts and a realistic top altitude', () => {
    const g = r.resorts.resorts.find((x) => x.name === 'Grimentz-Zinal')!;
    expect(g.topAltitude).toBeGreaterThan(2700);
    expect(r.details.find((d) => d.id === g.id)!.lifts.length).toBeGreaterThan(5);
  });
});
