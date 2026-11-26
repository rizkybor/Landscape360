/// <reference lib="webworker" />
import { isolinesFromGrid } from '../utils/contourMath';

// Turns a sampled elevation grid into contour lines off the main thread
// (computeIsolines in src/utils/TurfContourProvider.ts sends the grid and waits for the answer).

self.onmessage = (e: MessageEvent<{ id: number; lngs: number[]; lats: number[]; z: Float64Array; breaks: number[] }>) => {
  const { id, lngs, lats, z, breaks } = e.data;
  let lines = null;
  try {
    lines = isolinesFromGrid({ lngs, lats, z }, breaks);
  } catch {
    lines = null;
  }
  (self as unknown as Worker).postMessage({ id, lines });
};
