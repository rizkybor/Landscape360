import type { LngLatBounds, Map as MapboxMap } from 'mapbox-gl';
import { isolinesFromGrid, type Contours, type ContourGrid } from './contourMath';

export { contourBreaks, isolinesFromGrid, type Contours, type ContourGrid } from './contourMath';

// Contour lines for the current view, from the map's terrain (DEM). Two steps, both kept off
// the critical path of taps and drags (they used to run as one long task of 100–300 ms):
// 1. sampleGrid: elevations on a grid of points, read from the map (main thread only), in
//    slices of a few ms that give way to input, and dropped when the map moves again;
// 2. isolinesFromGrid: the lines themselves (pure maths), in a Web Worker when there is one
//    (src/workers/contourWorker.ts).

/** Points along the longer side of the view (fewer on phones) */
export const gridDensity = (isMobile: boolean) => (isMobile ? 40 : 80);

/** Evenly spaced cell centres between a and b, `step` apart */
const axis = (a: number, b: number, step: number) => {
  // A small epsilon: 0.2 / 0.005 is 39.999… in floating point
  const n = Math.max(2, Math.floor((b - a) / step + 1e-9));
  const pad = (b - a - (n - 1) * step) / 2;
  return Array.from({ length: n }, (_, i) => a + pad + i * step);
};

const yieldToInput = () =>
  new Promise<void>((resolve) => {
    const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (s?.yield) s.yield().then(resolve, () => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });

/**
 * Reads the terrain elevation (metres, without the map's exaggeration) on a grid over the
 * bounds. Runs in slices of about `sliceMs`; returns null when aborted or the map has no style.
 */
export const sampleGrid = async (
  map: MapboxMap,
  bounds: LngLatBounds,
  opts: { isMobile: boolean; signal?: AbortSignal; sliceMs?: number },
): Promise<ContourGrid | null> => {
  if (!map.isStyleLoaded()) return null;
  const west = bounds.getWest(), east = bounds.getEast(), south = bounds.getSouth(), north = bounds.getNorth();
  const step = Math.max(east - west, north - south) / gridDensity(opts.isMobile);
  if (!(step > 0)) return null;
  const lngs = axis(west, east, step);
  const lats = axis(south, north, step);

  // Once per run, not per point
  const terrain = map.getTerrain();
  const exaggeration = terrain && typeof terrain.exaggeration === 'number' && terrain.exaggeration !== 0 ? terrain.exaggeration : 1;

  const z = new Float64Array(lngs.length * lats.length);
  let min = Infinity, max = -Infinity;
  const sliceMs = opts.sliceMs ?? 8;
  let sliceStart = performance.now();
  for (let r = 0; r < lats.length; r++) {
    for (let c = 0; c < lngs.length; c++) {
      let e = 0;
      try {
        e = (map.queryTerrainElevation([lngs[c], lats[r]]) ?? 0) / exaggeration;
      } catch {
        e = 0;
      }
      z[r * lngs.length + c] = e;
      if (e < min) min = e;
      if (e > max) max = e;
    }
    if (performance.now() - sliceStart > sliceMs) {
      await yieldToInput();
      if (opts.signal?.aborted) return null;
      sliceStart = performance.now();
    }
  }
  if (opts.signal?.aborted || min === Infinity) return null;
  return { lngs, lats, z, min, max };
};

// --- The worker ----------------------------------------------------------------------------------

let worker: Worker | null | undefined;
const WORKER_TIMEOUT_MS = 15_000;
let nextId = 0;
const waiting = new Map<number, (lines: Contours | null) => void>();

const getWorker = (): Worker | null => {
  if (worker !== undefined) return worker;
  try {
    worker = typeof Worker === 'undefined' ? null : new Worker(new URL('../workers/contourWorker.ts', import.meta.url), { type: 'module' });
    worker?.addEventListener('message', (e: MessageEvent<{ id: number; lines: Contours | null }>) => {
      waiting.get(e.data.id)?.(e.data.lines);
      waiting.delete(e.data.id);
    });
    worker?.addEventListener('error', () => {
      // Not available (old browser, blocked): compute on the main thread from now on
      worker = null;
      for (const done of waiting.values()) done(null);
      waiting.clear();
    });
  } catch {
    worker = null;
  }
  return worker;
};

/** The lines of a grid, computed in the worker (or here when there is none) */
export const computeIsolines = (grid: ContourGrid, breaks: number[]): Promise<Contours | null> => {
  const w = getWorker();
  if (!w) return Promise.resolve(isolinesFromGrid(grid, breaks));
  return new Promise((resolve) => {
    const id = ++nextId;
    // A worker that never answers (failed to load) must not leave the contours empty
    const fallback = setTimeout(() => {
      if (!waiting.delete(id)) return;
      worker?.terminate();
      worker = null;
      resolve(isolinesFromGrid(grid, breaks));
    }, WORKER_TIMEOUT_MS);
    waiting.set(id, (lines) => {
      clearTimeout(fallback);
      resolve(lines);
    });
    w.postMessage({ id, lngs: grid.lngs, lats: grid.lats, z: grid.z, breaks });
  });
};

/** For tests: forget the worker */
export const resetContourWorker = () => {
  worker?.terminate();
  worker = undefined;
  waiting.clear();
};
