import { describe, expect, it } from 'vitest';
import { haversineKm, sortResorts, type RankedResort } from '../../src/web/geo.js';

function r(name: string, lat: number | null, lng: number | null): RankedResort {
  return {
    id: name.toLowerCase(), name, region: null, lat, lng, size: null, kmByDifficulty: { blue: 0, red: 0, black: 0 },
    liftsTotal: 0, topAltitude: null, extras: { snowpark: false, sledging: false, crossCountry: false, snowshoe: false, kids: false },
    openingDates: [], notes: [], url: null,
    status: { id: name, flaggedOpen: false, liftsOpen: 0, liftsTotal: 0, kmOpen: 0, kmTotal: 0, share: 0, colour: 'red' },
    distanceKm: null,
  };
}

describe('haversineKm', () => {
  it('measures Bern to Anzère', () => {
    expect(haversineKm({ lat: 46.948, lng: 7.4474 }, { lat: 46.295, lng: 7.402 })).toBeCloseTo(72.7, 0);
  });
});

describe('sortResorts', () => {
  const list = [r('Zinal', 46.13, 7.62), r('Anzère', 46.295, 7.402), r('Nowhere', null, null), r('Leysin', 46.34, 7.01)];

  it('sorts alphabetically without a location', () => {
    const out = sortResorts(list, null);
    expect(out.map((x) => x.name)).toEqual(['Anzère', 'Leysin', 'Nowhere', 'Zinal']);
    expect(out.every((x) => x.distanceKm === null)).toBe(true);
  });

  it('sorts by distance with a location, unknown locations last', () => {
    const out = sortResorts(list, { lat: 46.3, lng: 7.0 });
    expect(out.map((x) => x.name)).toEqual(['Leysin', 'Anzère', 'Zinal', 'Nowhere']);
    expect(out[0]!.distanceKm).toBeLessThan(10);
    expect(out[3]!.distanceKm).toBeNull();
  });

  it('sorts by travel time, unknown times after, nearest first', () => {
    const times: Record<string, { minutes: number; transfers: number } | null> = { zinal: { minutes: 90, transfers: 2 }, anzère: { minutes: 150, transfers: 1 }, leysin: null };
    const out = sortResorts(list, { lat: 46.3, lng: 7.0 }, 'time', (id) => times[id]);
    expect(out.map((x) => x.name)).toEqual(['Zinal', 'Anzère', 'Leysin', 'Nowhere']);
    expect(out[0]!.travel).toEqual({ minutes: 90, transfers: 2 });
    expect(out[2]!.travel).toBeNull();
    expect(out[3]!.travel).toBeUndefined();
  });

  it('ignores travel times without a start point', () => {
    const out = sortResorts(list, null, 'time', () => ({ minutes: 1, transfers: 0 }));
    expect(out.map((x) => x.name)).toEqual(['Anzère', 'Leysin', 'Nowhere', 'Zinal']);
    expect(out.every((x) => x.travel === undefined)).toBe(true);
  });
});
