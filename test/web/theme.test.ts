// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, basemapUrl, resolveTheme, sameBasemap, saveChoice, storedChoice, tintStyle } from '../../src/web/theme.js';

describe('theme', () => {
  beforeEach(() => localStorage.clear());

  it('follows the OS setting by default', () => {
    expect(storedChoice()).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('mocha', false)).toBe('mocha');
  });

  it('remembers an explicit choice and forgets it when set back to auto', () => {
    saveChoice('tokyonight');
    expect(storedChoice()).toBe('tokyonight');
    saveChoice('system');
    expect(storedChoice()).toBe('system');
    localStorage.setItem('magicmap-theme', 'frappe');
    expect(storedChoice()).toBe('mocha');
    localStorage.setItem('magicmap-theme', 'tokyonight-storm');
    expect(storedChoice()).toBe('tokyonight');
    localStorage.setItem('magicmap-theme', 'nonsense');
    expect(storedChoice()).toBe('system');
  });

  it('uses a dark basemap for dark themes', () => {
    expect(basemapUrl('light')).toMatch(/liberty$/);
    expect(basemapUrl('dark')).toMatch(/dark$/);
    expect(basemapUrl('mocha')).toMatch(/dark$/);
    expect(basemapUrl('tokyonight')).toMatch(/dark$/);
  });

  it('only reloads the map style when it would look different', () => {
    expect(sameBasemap('light', 'light')).toBe(true);
    expect(sameBasemap('light', 'dark')).toBe(false);
    expect(sameBasemap('dark', 'mocha')).toBe(false);
    expect(sameBasemap('mocha', 'tokyonight')).toBe(false);
  });

  it('tints background and water for Catppuccin, leaving other layers alone', () => {
    const style = {
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#000' } },
        { id: 'water', type: 'fill', paint: { 'fill-color': '#00f', 'fill-opacity': 1 } },
        { id: 'park', type: 'fill', paint: { 'fill-color': '#0f0' } },
      ],
    };
    const t = tintStyle(style, 'mocha');
    expect(t.layers[0]!.paint['background-color']).toBe('#1e1e2e');
    expect(t.layers[1]!.paint).toEqual({ 'fill-color': '#11111b', 'fill-opacity': 1 });
    expect(t.layers[2]).toBe(style.layers[2]);
    expect(tintStyle(style, 'tokyonight').layers[0]!.paint['background-color']).toBe('#1a1b26');
    expect(tintStyle(style, 'dark')).toBe(style);
  });

  it('marks the document with the theme and colour scheme', () => {
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.scheme).toBe('light');
    applyTheme('mocha');
    expect(document.documentElement.dataset.scheme).toBe('dark');
  });
});
