import { describe, expect, it } from 'vitest';
import { computeShare } from '../../src/shared/share.js';

describe('computeShare', () => {
  it('uses km open / km total when km figures exist', () => {
    expect(computeShare({ flaggedOpen: true, liftsOpen: 5, liftsTotal: 12, kmOpen: 13, kmTotal: 57 })).toEqual({ share: 13 / 57, colour: 'orange' });
  });
  it('is red when nothing is open', () => {
    expect(computeShare({ flaggedOpen: false, liftsOpen: 0, liftsTotal: 4, kmOpen: 0, kmTotal: 12 })).toEqual({ share: 0, colour: 'red' });
  });
  it('is green when fully open', () => {
    expect(computeShare({ flaggedOpen: true, liftsOpen: 6, liftsTotal: 6, kmOpen: 20, kmTotal: 20 })).toEqual({ share: 1, colour: 'green' });
  });
  it('falls back to lifts when there are no km figures', () => {
    expect(computeShare({ flaggedOpen: true, liftsOpen: 2, liftsTotal: 4, kmOpen: 0, kmTotal: 0 })).toEqual({ share: 0.5, colour: 'orange' });
  });
  it('shows an open resort with no figures at all as orange with share 0', () => {
    expect(computeShare({ flaggedOpen: true, liftsOpen: 0, liftsTotal: 0, kmOpen: 0, kmTotal: 0 })).toEqual({ share: 0, colour: 'orange' });
  });
  it('shows a closed resort with no figures as red', () => {
    expect(computeShare({ flaggedOpen: false, liftsOpen: 0, liftsTotal: 0, kmOpen: 0, kmTotal: 0 })).toEqual({ share: 0, colour: 'red' });
  });
  it('clamps share to 1 when upstream numbers are inconsistent', () => {
    expect(computeShare({ flaggedOpen: true, liftsOpen: 3, liftsTotal: 2, kmOpen: 30, kmTotal: 20 }).share).toBe(1);
  });
});
