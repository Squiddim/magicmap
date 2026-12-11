/** Colour themes: plain light/dark (default follows the OS) plus the Catppuccin and Tokyo Night flavours. */

export const THEME_CHOICES = [
  'system', 'light', 'dark',
  'latte', 'frappe', 'macchiato', 'mocha',
  'tokyonight', 'tokyonight-storm', 'tokyonight-moon', 'tokyonight-day',
] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type Theme = Exclude<ThemeChoice, 'system'>;

export const THEME_LABEL: Record<ThemeChoice, string> = {
  system: 'Auto',
  light: 'Light',
  dark: 'Dark',
  latte: 'Latte',
  frappe: 'Frappé',
  macchiato: 'Macchiato',
  mocha: 'Mocha',
  tokyonight: 'Night',
  'tokyonight-storm': 'Storm',
  'tokyonight-moon': 'Moon',
  'tokyonight-day': 'Day',
};

/** How the picker groups the choices. */
export const THEME_GROUPS: Array<{ label: string | null; choices: ThemeChoice[] }> = [
  { label: null, choices: ['system', 'light', 'dark'] },
  { label: 'Catppuccin', choices: ['latte', 'frappe', 'macchiato', 'mocha'] },
  { label: 'Tokyo Night', choices: ['tokyonight', 'tokyonight-storm', 'tokyonight-moon', 'tokyonight-day'] },
];

const LIGHT_THEMES: ReadonlySet<Theme> = new Set(['light', 'latte', 'tokyonight-day']);

export const STORAGE_KEY = 'magicmap-theme';
const STYLE_BASE = 'https://tiles.openfreemap.org/styles/';

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return typeof v === 'string' && (THEME_CHOICES as readonly string[]).includes(v);
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): Theme {
  return choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice;
}

export function isDark(theme: Theme): boolean {
  return !LIGHT_THEMES.has(theme);
}

export function basemapUrl(theme: Theme): string {
  return STYLE_BASE + (isDark(theme) ? 'dark' : 'liberty');
}

/** Flavour background / darker background, used to tint the basemap. */
const MAP_TINT: Partial<Record<Theme, { land: string; water: string }>> = {
  latte: { land: '#eff1f5', water: '#bcc0cc' },
  frappe: { land: '#303446', water: '#232634' },
  macchiato: { land: '#24273a', water: '#181926' },
  mocha: { land: '#1e1e2e', water: '#11111b' },
  tokyonight: { land: '#1a1b26', water: '#16161e' },
  'tokyonight-storm': { land: '#24283b', water: '#1f2335' },
  'tokyonight-moon': { land: '#222436', water: '#1e2030' },
  'tokyonight-day': { land: '#e1e2e7', water: '#c4c8da' },
};

/** Whether switching between two themes can keep the current map style. */
export function sameBasemap(a: Theme, b: Theme): boolean {
  return a === b || (basemapUrl(a) === basemapUrl(b) && !MAP_TINT[a] && !MAP_TINT[b]);
}

type StyleLayer = { id: string; type: string; paint?: Record<string, unknown> };
type StyleLike = { layers: StyleLayer[] };

/** Recolour the basemap's background and water for a Catppuccin or Tokyo Night flavour; other themes are left as is. */
export function tintStyle<S extends StyleLike>(style: S, theme: Theme): S {
  const tint = MAP_TINT[theme];
  if (!tint) return style;
  const layers = style.layers.map((l) => {
    if (l.type === 'background') return { ...l, paint: { ...l.paint, 'background-color': tint.land } };
    if (l.type === 'fill' && /water|ocean|lake|river/i.test(l.id)) return { ...l, paint: { ...l.paint, 'fill-color': tint.water } };
    return l;
  });
  return { ...style, layers };
}

export function storedChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isThemeChoice(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    /* private mode: just don't persist */
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const scheme = isDark(theme) ? 'dark' : 'light';
  root.dataset.scheme = scheme;
  root.style.colorScheme = scheme;
}
