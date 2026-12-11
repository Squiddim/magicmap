export type Colour = 'red' | 'orange' | 'green';
export type Size = 'small' | 'medium' | 'large';

export interface Extras {
  snowpark: boolean;
  sledging: boolean;
  crossCountry: boolean;
  snowshoe: boolean;
  kids: boolean;
}

export interface Resort {
  id: string;
  name: string;
  region: string | null;
  lat: number | null;
  lng: number | null;
  size: Size | null;
  kmByDifficulty: { blue: number; red: number; black: number };
  liftsTotal: number;
  topAltitude: number | null;
  extras: Extras;
  openingDates: string[];
  notes: string[];
  url: string | null;
}

export interface ResortStatus {
  id: string;
  flaggedOpen: boolean;
  liftsOpen: number;
  liftsTotal: number;
  kmOpen: number;
  kmTotal: number;
  share: number;
  colour: Colour;
}

export interface StatusFile { updatedAt: string; resorts: ResortStatus[] }
export interface ResortsFile { updatedAt: string; resorts: Resort[] }

export type ItemStatus = 'open' | 'closed' | 'unknown';
export type Difficulty = 'novice' | 'easy' | 'intermediate' | 'advanced' | 'route';

export interface Lift {
  id: string; name: string; type: string; capacity: number | null;
  elevationMin: number | null; elevationMax: number | null;
  lat: number; lng: number; status: ItemStatus;
}
export interface Slope {
  id: string; name: string; difficulty: Difficulty | null; lengthKm: number | null;
  lat: number; lng: number; status: ItemStatus;
}
export interface Poi { id: string; name: string; kind: 'restaurant' | 'accommodation'; lat: number; lng: number }
export interface ResortDetail { id: string; lifts: Lift[]; slopes: Slope[]; pois: Poi[]; updatedAt: string }

export type SourceName = 'stations' | 'facets' | 'mapstate' | 'realtime' | 'geometry';
export interface SourceMeta { lastSuccess: string | null; lastError: string | null; error: string | null }
export interface MetaFile { sources: Record<SourceName, SourceMeta> }

/** w, s, e, n — Magic Pass area; geometry fetch and default map view. */
export const MAGICPASS_BBOX: [number, number, number, number] = [5.8, 45.8, 10.5, 47.6];
