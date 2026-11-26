import { featureCollection, isolines, point } from '@turf/turf';
import type { FeatureCollection, LineString, MultiLineString } from 'geojson';

// The pure part of contour lines (no map, no DOM), shared by the main thread and
// src/workers/contourWorker.ts.

export type Contours = FeatureCollection<LineString | MultiLineString>;

export interface ContourGrid {
  lngs: number[];
  lats: number[];
  /** Elevations, row by row: z[row * lngs.length + col] for lats[row], lngs[col] */
  z: Float64Array;
  min: number;
  max: number;
}

/** Contour elevations from the lowest to the highest point, every `interval` metres */
export const contourBreaks = (min: number, max: number, interval: number): number[] => {
  if (!(interval > 0) || !Number.isFinite(min) || !Number.isFinite(max)) return [];
  const breaks: number[] = [];
  const start = Math.floor(min / interval) * interval;
  for (let i = start; i <= max + interval; i += interval) breaks.push(i);
  return breaks;
};

/** The contour lines of a sampled grid (pure; used by the worker and as its fallback) */
export const isolinesFromGrid = (grid: Pick<ContourGrid, 'lngs' | 'lats' | 'z'>, breaks: number[]): Contours | null => {
  if (breaks.length === 0) return null;
  const points = [];
  for (let r = 0; r < grid.lats.length; r++) {
    for (let c = 0; c < grid.lngs.length; c++) {
      points.push(point([grid.lngs[c], grid.lats[r]], { elevation: grid.z[r * grid.lngs.length + c] }));
    }
  }
  try {
    return isolines(featureCollection(points), breaks, { zProperty: 'elevation' }) as Contours;
  } catch (error) {
    console.error('Error generating isolines:', error);
    return null;
  }
};
