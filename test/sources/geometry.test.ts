import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeTile, fetchGeometry, joinFeatures, tileBounds, tilesForPoints, TILESETS } from '../../src/server/sources/geometry.js';
import type { ResortDetail } from '../../src/shared/types.js';

const lifts = readFileSync(new URL('../fixtures/tile-magic-pass-lifts.pbf', import.meta.url));
const trails = readFileSync(new URL('../fixtures/tile-magic-pass-alpin-ski-trails.pbf', import.meta.url));
const T = { x: 2133, y: 1453, z: 12 };
const VACHETTE = '9fea51ee-5883-49fc-923c-0174a7105eed';

function detail(id: string, liftIds: string[], at = { lat: 46.215, lng: 7.475 }): ResortDetail {
  return {
    id, updatedAt: 'x', pois: [], slopes: [],
    lifts: liftIds.map((l) => ({ id: l, name: l, type: 'Chairlift', capacity: null, elevationMin: null, elevationMax: null, status: 'open', ...at })),
  };
}

describe('tiles', () => {
  it('finds the tile for a point, with optional padding', () => {
    expect(tilesForPoints([{ lat: 46.19, lng: 7.55 }], 12, 0)).toEqual([{ x: 2133, y: 1454, z: 12 }]);
    expect(tilesForPoints([{ lat: 46.19, lng: 7.55 }, { lat: 46.191, lng: 7.551 }], 12, 1)).toHaveLength(9);
  });
  it('computes tile bounds', () => {
    const [w, s, e, n] = tileBounds(T);
    expect(w).toBeCloseTo(7.4707, 3);
    expect(e - w).toBeCloseTo(360 / 4096, 6);
    expect(n).toBeGreaterThan(s);
  });
});

describe('decodeTile', () => {
  it('decodes line features with lon/lat inside the tile', () => {
    const fs = decodeTile(lifts, T);
    expect(fs).toHaveLength(13);
    const [w, s, e, n] = tileBounds(T);
    for (const f of fs) {
      expect(f.geometry.type).toMatch(/LineString/);
      const coords = (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : (f.geometry as GeoJSON.MultiLineString).coordinates).flat();
      for (const [lng, lat] of coords) {
        expect(lng).toBeGreaterThanOrEqual(w - 1e-3);
        expect(lng).toBeLessThanOrEqual(e + 1e-3);
        expect(lat).toBeGreaterThanOrEqual(s - 1e-3);
        expect(lat).toBeLessThanOrEqual(n + 1e-3);
      }
    }
    expect(fs.find((f) => f.properties!.uuid === VACHETTE)!.properties!.name).toBe('Télésiège La Vachette');
  });
  it('accepts gzip-compressed tiles', () => {
    expect(decodeTile(gzipSync(lifts), T)).toHaveLength(13);
  });
  it('skips area polygons', () => {
    expect(decodeTile(trails, T).every((f) => f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon')).toBe(true);
  });
});

describe('joinFeatures', () => {
  it('groups features per resort with itemId, dropping unknown items', () => {
    const fs = [...decodeTile(lifts, T), ...decodeTile(trails, T)];
    const out = joinFeatures(fs, [detail('grimentz-zinal', [VACHETTE])]);
    expect([...out.keys()]).toEqual(['grimentz-zinal']);
    const fc = out.get('grimentz-zinal')!;
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]!.properties).toMatchObject({ itemId: VACHETTE, kind: 'lift' });
  });
  it('merges pieces of one item from several tiles', () => {
    const piece = (c: number[][]): GeoJSON.Feature => ({ type: 'Feature', properties: { uuid: 'A', kind: 'slope' }, geometry: { type: 'LineString', coordinates: c } });
    const out = joinFeatures([piece([[7, 46], [7.1, 46]]), piece([[7.1, 46], [7.2, 46]])], [{ ...detail('r', []), slopes: [{ id: 'A', name: 'A', difficulty: 'easy', lengthKm: 1, lat: 46, lng: 7, status: 'open' }] }]);
    const f = out.get('r')!.features[0]!;
    expect(f.geometry.type).toBe('MultiLineString');
    expect((f.geometry as GeoJSON.MultiLineString).coordinates).toHaveLength(2);
  });
});

describe('fetchGeometry', () => {
  it('requests every tile once per tileset and joins the result', async () => {
    const urls: string[] = [];
    const fake = async (u: string | URL | Request) => {
      const url = String(u);
      urls.push(url);
      if (url.includes('/12/2133/1453.')) return new Response(url.includes(TILESETS.lifts) ? lifts : trails);
      return new Response(null, { status: 404 });
    };
    const out = await fetchGeometry([detail('grimentz-zinal', [VACHETTE])], { token: 'pk.TEST', fetchFn: fake as typeof fetch, delayMs: 0, pad: 0 });
    expect(urls).toHaveLength(2);
    expect(urls[0]).toMatch(/^https:\/\/api\.mapbox\.com\/v4\/mmc-resalocal\.magic-pass-[a-z-]+\/12\/2133\/1453\.vector\.pbf\?access_token=pk\.TEST$/);
    expect(out.get('grimentz-zinal')!.features).toHaveLength(1);
  });
  it('fails loudly when a tile request errors with something other than 404', async () => {
    const fake = async () => new Response('nope', { status: 401 });
    await expect(fetchGeometry([detail('r', ['x'])], { token: 'pk.TEST', fetchFn: fake as typeof fetch, delayMs: 0, pad: 0 })).rejects.toThrow(/401/);
  });
});
