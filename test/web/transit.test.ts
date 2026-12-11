// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKey, connectionsUrl, defaultDeparture, fastest, formatMinutes, isDeparture, parseDuration, searchPlaces, travelDay, TravelTimes } from '../../src/web/transit.js';

describe('parseDuration', () => {
  it('reads the API duration format', () => {
    expect(parseDuration('00d01:23:00')).toBe(83);
    expect(parseDuration('01d00:05:00')).toBe(1445);
    expect(parseDuration(null)).toBeNull();
    expect(parseDuration('1:23')).toBeNull();
  });
});

describe('travelDay', () => {
  it('is the coming Saturday', () => {
    expect(travelDay(new Date(2026, 11, 10, 12))).toBe('2026-12-12'); // Thu
    expect(travelDay(new Date(2026, 11, 12, 6))).toBe('2026-12-12'); // Sat early
    expect(travelDay(new Date(2026, 11, 12, 9))).toBe('2026-12-19'); // Sat after 8
    expect(travelDay(new Date(2026, 11, 13, 9))).toBe('2026-12-19'); // Sun
  });
});

describe('departure', () => {
  it('defaults to next Saturday 08:00 and validates', () => {
    expect(defaultDeparture(new Date(2026, 11, 10, 12))).toEqual({ day: '2026-12-12', time: '08:00' });
    expect(isDeparture({ day: '2026-12-12', time: '07:30' })).toBe(true);
    expect(isDeparture({ day: '2026-12-12', time: undefined })).toBe(false);
    expect(isDeparture({ day: '', time: '07:30' })).toBe(false);
  });
});

describe('fastest', () => {
  it('picks the shortest connection and counts changes', () => {
    expect(fastest({ connections: [
      { duration: '00d02:10:00', transfers: 1 },
      { duration: '00d01:55:00', sections: [{ journey: {} }, { journey: null }, { journey: {} }, { journey: {} }] },
    ] })).toEqual({ minutes: 115, transfers: 2 });
    expect(fastest({ connections: [] })).toBeNull();
    expect(fastest({})).toBeNull();
  });
});

describe('formatMinutes', () => {
  it('formats', () => {
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(83)).toBe('1 h 23');
  });
});

describe('connectionsUrl', () => {
  it('sends coordinates and the departure', () => {
    const u = new URL(connectionsUrl({ lat: 46.948, lng: 7.4474 }, { lat: 46.34, lng: 7.01 }, { day: '2026-12-12', time: '08:00' }));
    expect(u.origin + u.pathname).toBe('https://transport.opendata.ch/v1/connections');
    expect(u.searchParams.get('from')).toBe('46.94800,7.44740');
    expect(u.searchParams.get('to')).toBe('46.34000,7.01000');
    expect(u.searchParams.get('date')).toBe('2026-12-12');
    expect(u.searchParams.get('time')).toBe('08:00');
    expect(u.searchParams.getAll('fields[]')).toContain('connections/duration');
  });
});

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

describe('TravelTimes', () => {
  beforeEach(() => localStorage.clear());
  const from = { lat: 46.948, lng: 7.4474 };
  const targets = [{ id: 'a', lat: 46.3, lng: 7.0 }, { id: 'b', lat: 46.1, lng: 7.6 }, { id: 'c', lat: 46.2, lng: 7.2 }];

  it('fetches each target once, caches, and skips cached ones next time', async () => {
    const fetcher = vi.fn((url: string) => json(url.includes('to=46.10000') ? { connections: [] } : { connections: [{ duration: '00d01:30:00', transfers: 1 }] }));
    const onResult = vi.fn();
    const tt = new TravelTimes(onResult, fetcher as unknown as typeof fetch);
    tt.setStart(from);
    await tt.request(targets);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(tt.get('a')).toEqual({ minutes: 90, transfers: 1 });
    expect(tt.get('b')).toBeNull();
    expect(localStorage.getItem(cacheKey(from, 'a', defaultDeparture(new Date())))).toContain('90');

    const fetcher2 = vi.fn(() => json({ connections: [] }));
    const tt2 = new TravelTimes(() => {}, fetcher2 as unknown as typeof fetch);
    tt2.setStart(from);
    await tt2.request(targets);
    expect(fetcher2).not.toHaveBeenCalled();
    expect(tt2.get('a')).toEqual({ minutes: 90, transfers: 1 });
  });

  it('overlapping requests fetch each target once', async () => {
    const fetcher = vi.fn(() => json({ connections: [{ duration: '00d00:40:00' }] }));
    const tt = new TravelTimes(() => {}, fetcher as unknown as typeof fetch);
    tt.setStart(from);
    await Promise.all([tt.request(targets), tt.request(targets)]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('leaves failures unknown and uncached', async () => {
    const tt = new TravelTimes(() => {}, (() => json({}, false)) as unknown as typeof fetch);
    tt.setStart(from);
    await tt.request(targets);
    expect(tt.get('a')).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });

  it('a new departure drops old results and refetches', async () => {
    const fetcher = vi.fn(() => json({ connections: [{ duration: '00d00:40:00' }] }));
    const tt = new TravelTimes(() => {}, fetcher as unknown as typeof fetch);
    tt.setStart(from);
    await tt.request(targets);
    tt.setDeparture({ day: '2030-01-05', time: '10:30' });
    expect(tt.get('a')).toBeUndefined();
    await tt.request(targets);
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect((fetcher.mock.calls[5] as unknown as [string])[0]).toContain('time=10%3A30');
  });

  it('a new start point drops old results', async () => {
    const tt = new TravelTimes(() => {}, (() => json({ connections: [{ duration: '00d00:40:00' }] })) as unknown as typeof fetch);
    tt.setStart(from);
    await tt.request(targets);
    expect(tt.get('a')).toBeDefined();
    tt.setStart({ lat: 46.5, lng: 6.6 });
    expect(tt.get('a')).toBeUndefined();
  });
});

describe('searchPlaces', () => {
  it('maps stations (x = latitude)', async () => {
    const fetcher = () => json({ stations: [{ name: 'Basel SBB', coordinate: { type: 'WGS84', x: 47.547408, y: 7.589547 } }, { name: 'No coords', coordinate: { x: null, y: null } }] });
    expect(await searchPlaces('Basel', fetcher as unknown as typeof fetch)).toEqual([{ name: 'Basel SBB', lat: 47.547408, lng: 7.589547 }]);
    expect(await searchPlaces('B', fetcher as unknown as typeof fetch)).toEqual([]);
  });
});
