import * as cheerio from 'cheerio';
import type { Extras, Size } from '../../shared/types.js';

export const STATIONS_URL = 'https://www.magicpass.ch/en/stations';
const ORIGIN = 'https://www.magicpass.ch';

/** Filter ids of the magicpass.ch destination list; each is fetched as `?options[]=<id>`. */
export const FACET_OPTIONS = {
  blue: 2428,
  red: 2427,
  black: 2429,
  snowpark: 2419,
  kids: 2421,
  sled: 2422,
  small: 2424,
  medium: 4491,
  large: 2425,
} as const;
type Facet = keyof typeof FACET_OPTIONS;

export interface StationEntry {
  name: string;
  region: string | null;
  openingDates: string[];
  notes: string[];
  liftsOpen: number;
  liftsTotal: number;
  kmOpen: number;
  kmTotal: number;
  flaggedOpen: boolean;
  size: Size | null;
  difficulties: { blue: boolean; red: boolean; black: boolean };
  /** crossCountry/snowshoe are always false here; they come from map data in merge. */
  extras: Extras;
  url: string | null;
}

const CARD_SELECTOR = 'a[href^="/en/ski-resorts/"][aria-label]';

function clean(s: string): string {
  return s.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

function parseCount(text: string): [number, number] {
  const m = /(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (!m) return [0, 0];
  return [Number(m[1]!.replace(',', '.')), Number(m[2]!.replace(',', '.'))];
}

/** Splits the opening-dates popup into lines; lines before the "Opening dates:" heading are notes. */
function parsePopup($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): { openingDates: string[]; notes: string[] } {
  const htmlText = el.html();
  if (!htmlText) return { openingDates: [], notes: [] };
  const lines = htmlText
    .split(/<\/p>|<br[^>]*>/i)
    .map((chunk) => clean($('<div>').html(chunk).text()))
    .filter((l) => l.length > 0);
  const notes: string[] = [];
  const openingDates: string[] = [];
  let afterHeading = false;
  for (const line of lines) {
    const heading = /^opening dates:?\s*/i.exec(line);
    if (heading) {
      afterHeading = true;
      const rest = line.slice(heading[0].length).trim();
      if (rest) openingDates.push(rest);
      continue;
    }
    (afterHeading ? openingDates : notes).push(line);
  }
  return { openingDates, notes };
}

function emptyExtras(): Extras {
  return { snowpark: false, sledging: false, crossCountry: false, snowshoe: false, kids: false };
}

export function parseStations(html: string): StationEntry[] {
  const $ = cheerio.load(html);
  const out: StationEntry[] = [];
  $(CARD_SELECTOR).each((_, a) => {
    const card = $(a);
    const name = clean(card.attr('aria-label') ?? '');
    if (!name) return;
    const regionText = clean(card.find('span.text-gray-500').first().text());
    const counts = card.find('span.font-bold');
    const [liftsOpen, liftsTotal] = parseCount(counts.eq(0).text());
    const [kmOpen, kmTotal] = parseCount(counts.eq(1).text());
    const state = card.find('.opening-state').first();
    const flaggedOpen = state.hasClass('bg-success') || /^open$/i.test(clean(state.text()));
    const { openingDates, notes } = parsePopup($, card.find('.btn-info-pop-text').first());
    const href = card.attr('href');
    out.push({
      name,
      region: regionText || null,
      openingDates,
      notes,
      liftsOpen,
      liftsTotal,
      kmOpen,
      kmTotal,
      flaggedOpen,
      size: null,
      difficulties: { blue: false, red: false, black: false },
      extras: emptyExtras(),
      url: href ? ORIGIN + href : null,
    });
  });
  return out;
}

function namesOnPage(html: string): Set<string> {
  const $ = cheerio.load(html);
  const names = new Set<string>();
  $(CARD_SELECTOR).each((_, a) => {
    const n = clean($(a).attr('aria-label') ?? '');
    if (n) names.add(n);
  });
  return names;
}

async function getText(fetchFn: typeof fetch, url: string): Promise<string> {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'magicpass-map/0.1' } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

export type FacetMap = Record<string, Facet[]>;

/** One filtered destination-list page per facet → resort name → facets it has. */
export async function fetchFacets(fetchFn: typeof fetch = fetch): Promise<FacetMap> {
  const out: FacetMap = {};
  for (const facet of Object.keys(FACET_OPTIONS) as Facet[]) {
    const names = namesOnPage(await getText(fetchFn, `${STATIONS_URL}?options[]=${FACET_OPTIONS[facet]}`));
    for (const n of names) (out[n] ??= []).push(facet);
  }
  return out;
}

/** Copies facets onto entries (mutates and returns them). */
export function applyFacets(entries: StationEntry[], facets: FacetMap): StationEntry[] {
  for (const e of entries) {
    for (const facet of facets[e.name] ?? []) {
      switch (facet) {
        case 'blue': case 'red': case 'black': e.difficulties[facet] = true; break;
        case 'snowpark': e.extras.snowpark = true; break;
        case 'kids': e.extras.kids = true; break;
        case 'sled': e.extras.sledging = true; break;
        case 'small': case 'medium': case 'large': e.size = facet; break;
      }
    }
  }
  return entries;
}

/** The destination list without facets. Throws if it yields 0 resorts. */
export async function fetchStationList(fetchFn: typeof fetch = fetch): Promise<StationEntry[]> {
  const entries = parseStations(await getText(fetchFn, STATIONS_URL));
  if (entries.length === 0) throw new Error('stations page yielded 0 resorts');
  return entries;
}

/** Destination list plus facets. */
export async function fetchStations(fetchFn: typeof fetch = fetch): Promise<StationEntry[]> {
  const entries = await fetchStationList(fetchFn);
  return applyFacets(entries, await fetchFacets(fetchFn));
}
