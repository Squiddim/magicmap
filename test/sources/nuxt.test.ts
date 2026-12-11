import { describe, expect, it } from 'vitest';
import { parseNuxtState } from '../../src/server/sources/nuxt.js';

const wrap = (js: string) => `<html><script>window.__NUXT__=${js};</script></html>`;

describe('parseNuxtState', () => {
  it('resolves parameters, assignments, Array(n), void 0 and booleans', () => {
    const html = wrap('(function(a,b){b.x=a;b["y z"]=[a,1.5];return {v:b,arr:Array(2),n:void 0,t:true,"q":-3}}("hi",{}))');
    expect(parseNuxtState(html)).toEqual({ v: { x: 'hi', 'y z': ['hi', 1.5] }, arr: [null, null], n: null, t: true, q: -3 });
  });

  it('decodes escaped strings', () => {
    expect(parseNuxtState(wrap('(function(a){return {u:"https:\\u002F\\u002Fx",a:a}}("\\"q\\""))'))).toEqual({ u: 'https://x', a: '"q"' });
  });

  it('refuses anything that is not a literal instead of running it', () => {
    expect(() => parseNuxtState(wrap('(function(a){return {x:alert(1)}}(1))'))).toThrow();
  });

  it('throws when the page has no state', () => {
    expect(() => parseNuxtState('<html></html>')).toThrow(/__NUXT__/);
  });
});
