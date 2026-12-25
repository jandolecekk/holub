import type { Point } from '../city/load.ts';

/** public/data/routes.json, written by buildRoutes in scripts/build-city.mjs. */
export interface Routes {
  walks: { kind: 'bridge' | 'street' | 'lane' | 'path' | 'square'; line: Point[] }[];
  squares: { name: string | null; ring: Point[] }[];
  parking: { orientation: string | null; ring: Point[] }[];
  trams: { line: string; to: string | null; path: Point[] }[];
  /** Memorials to victims: no targets and no reactions here. */
  quiet: Point[];
  /** Town halls and churches, where a wedding can take place. */
  ceremonies: Point[];
  /** Streets open to cars. Streets that meet share the exact point. A one-way line runs the way cars go. `speed` in m/s. */
  roads: { line: Point[]; oneway: boolean; speed: number }[];
  /** Tram stops, on the tracks, one for each direction. */
  stops: { at: Point; name: string | null }[];
}

export async function loadRoutes(base: string): Promise<Routes> {
  const response = await fetch(`${base}routes.json`);
  if (!response.ok) throw new Error(`routes.json: HTTP ${response.status}`);
  return response.json();
}
