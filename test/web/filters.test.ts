import { describe, expect, it } from 'vitest';
import { applyFilters, effectiveFilters, DEFAULT_FILTERS, filtersFromQuery, filtersToQuery, activeFilterCount, type FilterState } from '../../src/web/filters.js';
import type { RankedResort } from '../../src/web/geo.js';
import type { Colour, Resort } from '../../src/shared/types.js';

function r(id: string, o: Partial<Resort> = {}, colour: Colour = 'orange', distanceKm: number | null = 10): RankedResort {
  return {
    id, name: id, region: 'Valais', lat: 46, lng: 7, size: 'small', kmByDifficulty: { blue: 5, red: 0, black: 0 },
    liftsTotal: 3, topAltitude: 1800, extras: { snowpark: false, sledging: false, crossCountry: false, snowshoe: false, kids: false },
    openingDates: [], notes: [], url: null, ...o,
    status: { id, flaggedOpen: colour !== 'red', liftsOpen: 0, liftsTotal: 3, kmOpen: 0, kmTotal: 0, share: 0, colour },
    distanceKm,
  };
}
// open-only is on by default; most tests start from "everything" and set what they test
const f = (o: Partial<FilterState>): FilterState => ({ ...DEFAULT_FILTERS, openOnly: false, ...o });
const ids = (xs: RankedResort[]) => xs.map((x) => x.id);

describe('applyFilters', () => {
  const list = [
    r('closed', {}, 'red'),
    r('far', {}, 'green', 120),
    r('nowhere', { lat: null, lng: null }, 'orange', null),
    r('black', { kmByDifficulty: { blue: 1, red: 2, black: 3 }, topAltitude: 2500, size: 'large', region: 'Bern', extras: { snowpark: true, sledging: false, crossCountry: false, snowshoe: false, kids: true } }),
    r('lowish', { topAltitude: null }),
  ];

  it('keeps everything by default', () => {
    expect(ids(applyFilters(list, f({})))).toEqual(ids(list));
  });
  it('open only drops red resorts', () => {
    expect(ids(applyFilters(list, f({ openOnly: true })))).not.toContain('closed');
    expect(applyFilters(list, f({ openOnly: true }))).toHaveLength(4);
  });
  it('distance drops far and unknown-distance resorts', () => {
    expect(ids(applyFilters(list, f({ maxDistanceKm: 50 })))).toEqual(['closed', 'black', 'lowish']);
  });
  it('slope filter needs km of that colour', () => {
    expect(ids(applyFilters(list, f({ slopes: ['black'] })))).toEqual(['black']);
  });
  it('minimum top altitude drops unknown and lower', () => {
    expect(ids(applyFilters(list, f({ minTopAltitude: 2000 })))).toEqual(['black']);
  });
  it('values within a filter are OR, filters are AND', () => {
    expect(ids(applyFilters(list, f({ sizes: ['small', 'large'] })))).toEqual(ids(list));
    expect(ids(applyFilters(list, f({ sizes: ['small', 'large'], regions: ['Bern'] })))).toEqual(['black']);
    expect(ids(applyFilters(list, f({ extras: ['snowpark', 'kids'] })))).toEqual(['black']);
    expect(ids(applyFilters(list, f({ extras: ['snowpark', 'sledging'] })))).toEqual([]);
  });
});

describe('query round-trip', () => {
  it('round-trips a full filter state', () => {
    const s = f({ openOnly: true, maxDistanceKm: 80, sizes: ['large'], minTopAltitude: 2000, slopes: ['red', 'black'], extras: ['snowpark'], regions: ['Valais', 'Bern / Vaud'] });
    expect(filtersFromQuery(filtersToQuery(s))).toEqual(s);
  });
  it('default state gives an empty query', () => {
    expect(filtersToQuery(DEFAULT_FILTERS)).toBe('');
    expect(filtersFromQuery('')).toEqual(DEFAULT_FILTERS);
  });
  it('open-only is the default, open=0 turns it off', () => {
    expect(DEFAULT_FILTERS.openOnly).toBe(true);
    expect(filtersToQuery(f({}))).toBe('open=0');
    expect(filtersFromQuery('open=0').openOnly).toBe(false);
    expect(filtersFromQuery('open=1').openOnly).toBe(true);
  });
  it('ignores junk values', () => {
    expect(filtersFromQuery('size=huge&slope=pink&dist=abc&alt=-5')).toEqual(DEFAULT_FILTERS);
  });
});

describe('activeFilterCount', () => {
  it('counts set filters', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, slopes: ['red', 'black'] })).toBe(1);
    expect(activeFilterCount(f({ slopes: ['red', 'black'] }))).toBe(2); // closed shown + slopes
  });
});

describe('effectiveFilters', () => {
  it('drops the distance filter while the location is unknown', () => {
    expect(effectiveFilters(f({ maxDistanceKm: 50, openOnly: true }), false)).toEqual(f({ openOnly: true }));
  });
  it('keeps it once located', () => {
    expect(effectiveFilters(f({ maxDistanceKm: 50 }), true).maxDistanceKm).toBe(50);
  });
});
