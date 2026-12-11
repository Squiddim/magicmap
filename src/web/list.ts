import type { RankedResort } from './geo.js';
import { clockSvg } from './marker.js';
import { formatMinutes } from './transit.js';

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function figures(r: RankedResort): string {
  const s = r.status;
  const parts: string[] = [];
  if (s.liftsTotal > 0) parts.push(`${s.liftsOpen}/${s.liftsTotal} lifts`);
  if (s.kmTotal > 0) parts.push(`${s.kmOpen}/${s.kmTotal} km`);
  if (!parts.length) parts.push(s.colour === 'red' ? 'closed' : 'open');
  return parts.join(' · ');
}

export function formatKm(km: number | null): string {
  if (km === null) return '';
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** "1 h 23 by public transport, 1 change" / "no connection" / "" (unknown). */
export function formatTravel(r: RankedResort, long = false): string {
  if (r.travel === undefined) return '';
  if (r.travel === null) return 'no connection';
  const t = formatMinutes(r.travel.minutes);
  if (!long) return t;
  const ch = r.travel.transfers;
  return `${t} by public transport, ${ch === 0 ? 'direct' : `${ch} change${ch === 1 ? '' : 's'}`}`;
}

export function renderList(ul: HTMLElement, resorts: RankedResort[], onSelect: (id: string) => void): void {
  ul.innerHTML = resorts
    .map(
      (r) => `<li><button type="button" class="row" data-id="${esc(r.id)}">
        <span class="row-icon">${clockSvg(r.status.share, r.status.colour, 30)}</span>
        <span class="row-main"><span class="row-name">${esc(r.name)}</span>
        <span class="row-sub">${esc(figures(r))}${r.region ? ` · ${esc(r.region)}` : ''}${r.lat === null ? ' · no location' : ''}</span></span>
        <span class="row-dist">${r.travel ? `<b class="row-time" title="${esc(formatTravel(r, true))}">${esc(formatTravel(r))}</b>` : ''}<span>${formatKm(r.distanceKm)}</span></span>
      </button></li>`,
    )
    .join('');
  ul.querySelectorAll<HTMLButtonElement>('button.row').forEach((b) => b.addEventListener('click', () => onSelect(b.dataset.id!)));
}
