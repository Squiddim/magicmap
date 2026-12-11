import { describe, expect, it } from 'vitest';
import { groupLifts, groupSlopes, itemColour, resortIdFromHash, DIFFICULTY_COLOUR } from '../../src/web/resort.js';
import type { Lift, Slope } from '../../src/shared/types.js';

const lift = (id: string, type: string, status: Lift['status']): Lift => ({
  id, name: id, type, capacity: null, elevationMin: null, elevationMax: null, lat: 0, lng: 0, status,
});
const slope = (id: string, difficulty: Slope['difficulty'], status: Slope['status']): Slope => ({
  id, name: id, difficulty, lengthKm: 1, lat: 0, lng: 0, status,
});

describe('itemColour', () => {
  it('maps status to signal colours', () => {
    expect(itemColour('open')).toBe('#2fa84f');
    expect(itemColour('closed')).toBe('#d93a3a');
    expect(itemColour('unknown')).toBe('#8a8f98');
  });
});

describe('groupLifts', () => {
  it('groups by type, open first then by name', () => {
    const g = groupLifts([lift('B', 'Chairlift', 'closed'), lift('C', 'Chairlift', 'open'), lift('A', 'Chairlift', 'closed'), lift('Z', 'Gondola', 'unknown')]);
    expect(Object.keys(g)).toEqual(['Chairlift', 'Gondola']);
    expect(g.Chairlift!.map((l) => l.id)).toEqual(['C', 'A', 'B']);
  });
});

describe('groupSlopes', () => {
  it('orders by difficulty, unknown difficulty last', () => {
    const g = groupSlopes([slope('x', null, 'open'), slope('r', 'intermediate', 'open'), slope('b', 'easy', 'closed'), slope('k', 'advanced', 'open')]);
    expect(Object.keys(g)).toEqual(['easy', 'intermediate', 'advanced', 'other']);
  });
  it('has a colour per difficulty', () => {
    expect(DIFFICULTY_COLOUR.advanced).toBe('#1d2330');
  });
});

describe('resortIdFromHash', () => {
  it('reads the id from #/resort/<id>', () => {
    expect(resortIdFromHash('#/resort/anzere')).toBe('anzere');
    expect(resortIdFromHash('#/resort/anzere/')).toBe('anzere');
    expect(resortIdFromHash('#/resort/les-diablerets')).toBe('les-diablerets');
    expect(resortIdFromHash('')).toBeNull();
    expect(resortIdFromHash('#/')).toBeNull();
    expect(resortIdFromHash('#/resort/')).toBeNull();
  });
});
