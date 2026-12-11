import type { Colour } from '../shared/types.js';

export const COLOURS: Record<Colour, string> = { red: '#d93a3a', orange: '#f29d1a', green: '#2fa84f' };

const f = (n: number) => Number(n.toFixed(3));

/** A circle that fills clockwise from 12 o'clock by `share` (0–1), ring and fill in the signal colour. */
export function clockSvg(share: number, colour: Colour, sizePx = 28): string {
  const c = COLOURS[colour];
  const cx = sizePx / 2;
  const cy = sizePx / 2;
  const stroke = Math.max(2, sizePx / 12);
  const r = cx - stroke / 2;
  const fr = r - stroke / 2; // fill sits inside the ring
  const s = Math.min(1, Math.max(0, share));
  let fill = '';
  if (s >= 1) {
    fill = `<circle class="fill" cx="${cx}" cy="${cy}" r="${f(fr)}" fill="${c}"/>`;
  } else if (s > 0) {
    const a = s * 2 * Math.PI;
    const x = cx + fr * Math.sin(a);
    const y = cy - fr * Math.cos(a);
    const large = s > 0.5 ? 1 : 0;
    fill = `<path class="fill" d="M ${cx} ${cy} L ${cx} ${f(cy - fr)} A ${f(fr)} ${f(fr)} 0 ${large} 1 ${f(x)} ${f(y)} Z" fill="${c}"/>`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}">` +
    `<circle cx="${cx}" cy="${cy}" r="${f(r)}" fill="#fff"/>` +
    fill +
    `<circle class="ring" cx="${cx}" cy="${cy}" r="${f(r)}" fill="none" stroke="${c}" stroke-width="${stroke}"/>` +
    `</svg>`
  );
}
