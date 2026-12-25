/** What the builders of the near city get and what they hand back. The core (site.ts, photo.ts, out.ts) implements it. */
import type { HeightField } from '../../src/city/height-field.ts';
import type { CityMap } from '../../src/city/load.ts';
import type { NearIndex, Surface } from '../../src/city/near/format.ts';

export type Vec3 = [x: number, y: number, z: number];

export interface Site {
  /** Before anything is rebuilt: heights of the bare ground, of the photographed mesh and of bridges. */
  heights: HeightField;
  /** Simple solids of the city model, three corners per triangle, world metres. Bridges are already moved to meet the photo. */
  buildings: Float32Array; bridges: Float32Array;
  map: CityMap;
  /** True where something should be rebuilt in this run. */
  wanted(x: number, z: number): boolean;
  /** Name of the builder that owns a building or spot (see claims.ts), or null: then the general builders do it. */
  claimed(x: number, z: number): string | null;
  photo: Photo;
}

/** The photographed mesh at its finest level, read on the processor. */
export interface Photo {
  /**
   * Looks straight at a rectangle and returns what the photo shows there. `origin` is its lower left corner, `right` and `up`
   * are unit vectors, `n` points towards the viewer. Only surface between `behind` and `before` metres of the plane counts.
   */
  look(view: { origin: Vec3; right: Vec3; up: Vec3; n: Vec3; width: number; height: number; texel: number; behind: number; before: number }): Promise<Shot>;
  /** Triangles of the mesh inside a box, world metres, three corners per triangle, for measuring shapes. */
  triangles(low: Vec3, high: Vec3): Promise<Float32Array>;
}

/** Row 0 is the top. `rgb` is as photographed (sRGB); `depth` is metres in front of the plane; `known` is 0 where nothing was hit. */
export interface Shot { w: number; h: number; rgb: Uint8Array; depth: Float32Array; known: Uint8Array }

/** A small picture for one surface. The core packs patches into the pages of a cell; `uv` of the surface is 0 to 1 within the patch, v down. */
export interface Patch { w: number; h: number; rgb: Uint8Array }

export interface Out {
  /** Goes to the cell under its middle, so keep one surface smaller than about 30 m. */
  add(surface: Omit<Surface, 'page'>, patch?: Patch): void;
  /** The photographed mesh is hidden between two heights in this square of half a metre. Several calls join to one range. */
  cut(x: number, z: number, low: number, high: number): void;
  /** New height of what one can stand on, for the square metre around the point. */
  stand(x: number, z: number, y: number): void;
  /** A passage one can fly through; stand() then gives the top of the building there, see src/city/near/gates.ts. */
  gate(gate: NonNullable<NearIndex['gates']>[number]): void;
}

export type Build = (site: Site, out: Out) => Promise<void>;
