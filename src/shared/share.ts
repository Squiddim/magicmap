import type { Colour } from './types.js';

export interface ShareInput {
  flaggedOpen: boolean;
  liftsOpen: number;
  liftsTotal: number;
  kmOpen: number;
  kmTotal: number;
}

/** Share of a resort that is open (km first, lifts as fallback) and its signal colour. */
export function computeShare(c: ShareInput): { share: number; colour: Colour } {
  let share = 0;
  if (c.kmTotal > 0) share = c.kmOpen / c.kmTotal;
  else if (c.liftsTotal > 0) share = c.liftsOpen / c.liftsTotal;
  share = Math.min(1, Math.max(0, share));

  let colour: Colour;
  if (share >= 1) colour = 'green';
  else if (share > 0) colour = 'orange';
  else colour = c.flaggedOpen || c.liftsOpen > 0 || c.kmOpen > 0 ? 'orange' : 'red';
  return { share, colour };
}
