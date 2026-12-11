import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fetchStations, parseStations, FACET_OPTIONS } from '../../src/server/sources/stations.js';

const fixture = readFileSync(new URL('../fixtures/stations.html', import.meta.url), 'utf8');

function card(slug: string, name: string): string {
  return `<a href="/en/ski-resorts/${slug}" aria-label="${name}" title="${name}" class="rounded-aio-block"><span><h2>${name}</h2></span></a>`;
}

describe('parseStations', () => {
  const all = parseStations(fixture);

  it('finds all resorts on the page', () => {
    expect(all.length).toBe(95);
  });

  it('parses counts, region, status and dates for an open resort', () => {
    expect(all.find((e) => e.name === 'Anzère')).toMatchObject({
      region: 'Valais', liftsOpen: 5, liftsTotal: 12, kmOpen: 13, kmTotal: 57,
      flaggedOpen: true, openingDates: ['04.12.2026 – 04.04.2027'], notes: [],
      url: 'https://www.magicpass.ch/en/ski-resorts/anzere-4',
    });
  });

  it('parses a closed resort without opening dates', () => {
    expect(all.find((e) => e.name === 'Aeschiallmend')).toMatchObject({
      region: 'Bern', liftsOpen: 0, liftsTotal: 4, kmOpen: 0, kmTotal: 12, flaggedOpen: false, openingDates: [],
    });
  });

  it('keeps multi-area opening dates as separate lines and notes before the heading apart', () => {
    const g = all.find((e) => e.name === 'Bergbahnen Gstaad')!;
    expect(g.openingDates).toHaveLength(7);
    expect(g.openingDates[0]).toBe('Saanenmöser-Saanerslochgrat and Hornberg: 05.12.2026 – 04.04.2027');
    expect(g.notes).toEqual(['Gsteig-Sanetsch cable car not included']);
  });

  it('handles a resort with 0/0 figures', () => {
    expect(all.find((e) => e.name === 'Bernex')).toMatchObject({ liftsTotal: 0, kmTotal: 0, region: 'France' });
  });

  it('returns nothing for a page without resort cards', () => {
    expect(parseStations('<html></html>')).toEqual([]);
  });
});

describe('fetchStations', () => {
  it('throws when the page yields 0 resorts', async () => {
    await expect(fetchStations(async () => new Response('<html></html>'))).rejects.toThrow(/0 resorts/);
  });

  it('adds facets from the filtered pages', async () => {
    const urls: string[] = [];
    const fake = async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/en/stations')) return new Response(fixture);
      if (url.includes(`options[]=${FACET_OPTIONS.black}`)) return new Response(card('anzere-4', 'Anzère'));
      if (url.includes(`options[]=${FACET_OPTIONS.large}`)) return new Response(card('anzere-4', 'Anzère'));
      if (url.includes(`options[]=${FACET_OPTIONS.sled}`)) return new Response(card('axalp', 'Axalp'));
      return new Response('');
    };
    const all = await fetchStations(fake as typeof fetch);
    const anz = all.find((e) => e.name === 'Anzère')!;
    expect(anz.difficulties).toEqual({ blue: false, red: false, black: true });
    expect(anz.size).toBe('large');
    expect(anz.extras.sledging).toBe(false);
    expect(all.find((e) => e.name === 'Axalp')!.extras.sledging).toBe(true);
    expect(all.find((e) => e.name === 'Axalp')!.size).toBeNull();
    expect(urls.length).toBe(1 + Object.keys(FACET_OPTIONS).length);
  });
});
