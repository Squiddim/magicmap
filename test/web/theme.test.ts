// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, THEME_CHOICES, THEME_GROUPS, basemapUrl, resolveTheme, sameBasemap, saveChoice, storedChoice, tintStyle } from '../../src/web/theme.js';

describe('theme', () => {
  beforeEach(() => localStorage.clear());

  it('follows the OS setting by default', () => {
    expect(storedChoice()).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('mocha', false)).toBe('mocha');
  });

  it('remembers an explicit choice and forgets it when set back to auto', () => {
    saveChoice('frappe');
    expect(storedChoice()).toBe('frappe');
    saveChoice('system');
    expect(storedChoice()).toBe('system');
    localStorage.setItem('magicmap-theme', 'nonsense');
    expect(storedChoice()).toBe('system');
  });

  it('uses a dark basemap for dark themes', () => {
    expect(basemapUrl('light')).toMatch(/liberty$/);
    expect(basemapUrl('latte')).toMatch(/liberty$/);
    expect(basemapUrl('dark')).toMatch(/dark$/);
    expect(basemapUrl('macchiato')).toMatch(/dark$/);
    expect(basemapUrl('tokyonight-storm')).toMatch(/dark$/);
    expect(basemapUrl('tokyonight-day')).toMatch(/liberty$/);
  });

  it('only reloads the map style when it would look different', () => {
    expect(sameBasemap('light', 'light')).toBe(true);
    expect(sameBasemap('light', 'dark')).toBe(false);
    expect(sameBasemap('dark', 'mocha')).toBe(false);
    expect(sameBasemap('mocha', 'frappe')).toBe(false);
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

  it('lists every theme in the picker exactly once', () => {
    expect(THEME_GROUPS.flatMap((g) => g.choices).sort()).toEqual([...THEME_CHOICES].sort());
  });

  it('marks the document with the theme and colour scheme', () => {
    applyTheme('latte');
    expect(document.documentElement.dataset.theme).toBe('latte');
    expect(document.documentElement.dataset.scheme).toBe('light');
    applyTheme('mocha');
    expect(document.documentElement.dataset.scheme).toBe('dark');
  });
});
