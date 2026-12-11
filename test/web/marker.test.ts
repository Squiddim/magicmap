// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clockSvg, COLOURS } from '../../src/web/marker.js';

const parse = (s: string) => new DOMParser().parseFromString(s, 'image/svg+xml').documentElement;

describe('clockSvg', () => {
  it('draws only an outline ring when nothing is open', () => {
    const svg = parse(clockSvg(0, 'red', 40));
    expect(svg.querySelectorAll('circle.ring')).toHaveLength(1);
    expect(svg.querySelector('circle.ring')!.getAttribute('stroke')).toBe(COLOURS.red);
    expect(svg.querySelector('.fill')).toBeNull();
  });

  it('fills the whole circle when fully open', () => {
    const fill = parse(clockSvg(1, 'green', 40)).querySelector('circle.fill');
    expect(fill).not.toBeNull();
    expect(fill!.getAttribute('fill')).toBe(COLOURS.green);
  });

  it('draws a wedge from 12 to 3 o\'clock for a quarter', () => {
    const svg = parse(clockSvg(0.25, 'orange', 40));
    const d = svg.querySelector('path.fill')!.getAttribute('d')!;
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [cx, cy] = [20, 20];
    // starts at centre, goes up to 12 o'clock, arc ends at 3 o'clock
    expect(nums.slice(0, 2)).toEqual([cx, cy]);
    const r = cy - nums[3]!;
    expect(nums[2]).toBe(cx);
    expect(nums.at(-2)).toBeCloseTo(cx + r, 5);
    expect(nums.at(-1)).toBeCloseTo(cy, 5);
  });

  it('uses the large-arc flag past half', () => {
    const d = parse(clockSvg(0.75, 'orange', 40)).querySelector('path.fill')!.getAttribute('d')!;
    expect(d).toMatch(/A [\d.]+ [\d.]+ 0 1 1/);
  });
});
