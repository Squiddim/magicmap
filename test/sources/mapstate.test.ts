import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractItems, fetchMapState } from '../../src/server/sources/mapstate.js';
import { parseNuxtState } from '../../src/server/sources/nuxt.js';

const html = readFileSync(new URL('../fixtures/map.html', import.meta.url), 'utf8');

describe('extractItems', () => {
  const items = extractItems(parseNuxtState(html));
  const count = (f: string) => items.filter((i) => i.family === f).length;

  it('extracts every point of the season', () => {
    expect(items.length).toBe(2883);
    expect(count('ski_trail')).toBe(1167);
    expect(count('ski_lift')).toBe(644);
    expect(count('destinations')).toBe(95);
  });

  it('maps lift attributes', () => {
    const t = items.find((i) => i.name === 'Tsarva')!;
    expect(t.lift).toEqual({ type: 'Chairlift', capacity: 5 });
    expect(t.elevationMax).toBeCloseTo(2721.6);
    expect(t.resortNames).toContain('Grimentz-Zinal');
    expect(t.destinationUuids).toEqual(['2fad5b67-57e6-44ea-be33-2440775fc4fd']);
  });

  it('drops impossible elevations such as the upstream 20115 m typo', () => {
    const state = { pinia: { services: { active: [
      { uuid: 'a', name: 'L3', _geoloc: { lat: 46, lng: 7 }, itinerary: { elevation_min: 2159, elevation_max: 20115 } },
    ] } } };
    const l = extractItems(state)[0]!;
    expect(l.elevationMin).toBe(2159);
    expect(l.elevationMax).toBeNull();
  });

  it('maps slope difficulty and length', () => {
    const s = items.find((i) => i.name === '14 • Arpille 1')!;
    expect(s).toMatchObject({ family: 'ski_trail', difficultyCode: 3, lengthKm: 0.4, category: 'ski_intermediate' });
  });

  it('keeps categories for extras detection', () => {
    expect(items.some((i) => i.categories.includes('Snowshoeing'))).toBe(true);
  });
});

describe('fetchMapState', () => {
  it('throws when the page yields no items', async () => {
    const empty = '<script>window.__NUXT__=(function(a){return {pinia:{services:{active:[]}}}}(1));</script>';
    await expect(fetchMapState(async () => new Response(empty))).rejects.toThrow(/0 items/);
  });
});

describe('extractMapboxToken', () => {
  it('reads the public Mapbox token of the map site', async () => {
    const { extractMapboxToken } = await import('../../src/server/sources/mapstate.js');
    expect(extractMapboxToken(parseNuxtState(html))).toBe('pk.FIXTURE_RESALOCAL_TOKEN');
  });
  it('throws when the state has no token', async () => {
    const { extractMapboxToken } = await import('../../src/server/sources/mapstate.js');
    expect(() => extractMapboxToken({})).toThrow(/token/);
  });
});
