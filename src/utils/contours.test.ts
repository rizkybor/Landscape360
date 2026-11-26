import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { contourBreaks, isolinesFromGrid } from './contourMath';
import { computeIsolines, resetContourWorker, sampleGrid } from './TurfContourProvider';

// A cone: highest in the middle
const fakeMap = (opts: { exaggeration?: number; styleLoaded?: boolean } = {}) => {
  const calls = { query: 0 };
  return {
    calls,
    map: {
      isStyleLoaded: () => opts.styleLoaded ?? true,
      getTerrain: () => ({ exaggeration: opts.exaggeration ?? 1 }),
      queryTerrainElevation: ([lng, lat]: [number, number]) => {
        calls.query++;
        return (1000 - 5000 * Math.hypot(lng - 110.5, lat + 7.5)) * (opts.exaggeration ?? 1);
      },
    } as never,
  };
};
const bounds = { getWest: () => 110.4, getEast: () => 110.6, getSouth: () => -7.6, getNorth: () => -7.4 } as never;

describe('contours', () => {
  // No Web Worker in the test environment: the lines are computed on the main thread
  beforeEach(() => {
    vi.stubGlobal('Worker', undefined);
    resetContourWorker();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('makes breaks every interval from the lowest to the highest point', () => {
    expect(contourBreaks(12, 60, 25)).toEqual([0, 25, 50, 75]);
    expect(contourBreaks(0, 10, 0)).toEqual([]);
    expect(contourBreaks(Infinity, 10, 5)).toEqual([]);
  });

  it('samples a grid without the exaggeration, reading the terrain once per point', async () => {
    const { map, calls } = fakeMap({ exaggeration: 1.5 });
    const grid = await sampleGrid(map, bounds, { isMobile: true });
    expect(grid).not.toBeNull();
    expect(grid!.lngs.length * grid!.lats.length).toBe(calls.query);
    expect(grid!.lngs.length).toBe(40);
    expect(grid!.max).toBeLessThanOrEqual(1000);
    expect(grid!.max).toBeGreaterThan(950);
  });

  it('gives way between slices and stops when aborted', async () => {
    const { map } = fakeMap();
    const job = new AbortController();
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const pending = sampleGrid(map, bounds, { isMobile: false, signal: job.signal, sliceMs: -1 });
    job.abort();
    expect(await pending).toBeNull();
    expect(timer).toHaveBeenCalled();
    timer.mockRestore();
  });

  it('returns nothing before the style has loaded', async () => {
    expect(await sampleGrid(fakeMap({ styleLoaded: false }).map, bounds, { isMobile: true })).toBeNull();
  });

  it('draws closed rings around the summit (on the main thread when there is no worker)', { timeout: 20000 }, async () => {
    const grid = await sampleGrid(fakeMap().map, bounds, { isMobile: true });
    const lines = await computeIsolines(grid!, contourBreaks(grid!.min, grid!.max, 100));
    expect(lines?.features.length).toBeGreaterThan(3);
    const elevations = lines!.features.map((f) => f.properties?.elevation);
    expect(elevations).toContain(900);
    expect(isolinesFromGrid(grid!, [])).toBeNull();
  });
});
