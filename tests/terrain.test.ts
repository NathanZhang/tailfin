import { describe, expect, it } from 'vitest';
import { DataTexture, DataUtils, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createGroundSampler } from '@/world/terrain/ground-surface';
import {
  surfaceProjection,
  surfaceTiles,
  surfaceEndpoint,
  SURFACE_GRID,
} from '@/world/streaming/surface-tiles';
import {
  createDemGridSampler,
  smoothUnderwaterCoastalShelf,
  sweepShelfForward,
  sweepShelfBackward,
  packDemGridToHalfFloat,
  sampleGlobalDemFromCache,
} from '@/world/streaming/dem-stitcher';
import { createClipmapGeometry } from '@/world/terrain/terrain-geometry';
import { createGlobalGeoTransform } from '@/world/geo-math';
import { captureCoverage, resolveCoverage } from '@/world/streaming/capture-coverage';
import type { ColorTileImage } from '@/world/streaming/tile-streamer';
import { detailProfile, takeProfile, tileLayout } from '@/world/streaming/tile-layout';
import {
  collectDetailTileJobs,
  collectFarTileJobs,
  collectMidTileJobs,
} from '@/world/streaming/tile-scheduler';
import {
  COLOR_CACHE_MAX_ENTRIES,
  CLIPMAP_BASE_CELL,
  DEM_CACHE_MAX_ENTRIES,
  EARTH_CIRCUMFERENCE_M,
  ESRI_IMAGERY_URL,
  FAR_WINDOW_METERS,
  MID_WINDOW_METERS,
  TILE_PX,
} from '@/world/world-constants';

describe('Cirrus surface maps', () => {
  it('reuses the overlapping array layers even across the antimeridian', () => {
    const left = surfaceTiles(12, 4095, 2300, 9200);
    const right = surfaceTiles(12, 4096, 2300, 9200);
    for (const tiles of [left, right]) {
      expect(new Set(tiles.map((t) => t.layer)).size).toBe(SURFACE_GRID ** 2);
      expect(tiles.every((t) => t.layer >= 0 && t.layer < SURFACE_GRID ** 2)).toBe(true);
      expect(tiles.every((t) => Number(t.key.split('/')[1]) < 4096)).toBe(true);
    }
    expect(
      right.filter((t) => left.some((prev) => prev.key === t.key && prev.layer === t.layer)),
    ).toHaveLength(6);
    expect(surfaceTiles(12, -1, 0, 9200)).toHaveLength(6);
  });

  it('aligns surface pixels with the imagery and skips the polar fallback', () => {
    for (const lat of [-79, -30, 0, 46.5, 63, 81]) {
      const p = surfaceProjection(lat, 179.99)!;
      const g = createGlobalGeoTransform(lat, 179.99);
      expect(p.originX).toBeCloseTo(g.normX0 * 2 ** p.zoom);
      expect(p.originY).toBeCloseTo(g.normY0 * 2 ** p.zoom);
      expect(p.tileScale).toBeCloseTo(g.normPerMeter * 2 ** p.zoom);
      expect(1 / p.tileScale).toBeGreaterThanOrEqual(5500);
    }
    expect(surfaceProjection(-89, 0)).toBeNull();
  });

  it('accepts versioned public vector tiles only at the expected origin', () => {
    const root = 'https://tiles.openfreemap.org/planet/20260101_120000_pt/';
    const url = root + '{z}/{x}/{y}.pbf';
    expect(surfaceEndpoint({ tiles: [url] })).toBe(root);
    for (const other of [
      url.replace('https', 'http'),
      url.replace('.org/', '.org.example/'),
      url + '?other=1',
      null,
      3,
    ]) {
      expect(surfaceEndpoint({ tiles: [other] })).toBeNull();
    }
    expect(surfaceEndpoint({})).toBeNull();
  });
});

describe('Cirrus terrain cascades', () => {
  it('places tires on the two rendered triangles as terrain layers arrive', () => {
    const cell = CLIPMAP_BASE_CELL;
    const bounds = () => uniform(new Vector4(-2 * cell, -2 * cell, 1 / (4 * cell), 0));
    const uniforms = { uBaseBounds: bounds(), uMidBounds: bounds(), uDetailBounds: bounds() };
    const flat = (y: number) =>
      new DataTexture(new Uint16Array(5 * 5 * 4).fill(DataUtils.toHalfFloat(y)), 5, 5);
    const detailDemTex = flat(10);
    // A single high vertex on the diagonal would be smoothed out by bilinear sampling.
    detailDemTex.image.data![4 * (3 * 5 + 3)] = DataUtils.toHalfFloat(30);
    const sample = createGroundSampler(
      { baseDemTex: flat(2), midDemTex: flat(4), detailDemTex, sampleElevation: () => 1 },
      uniforms,
    );
    expect(sample(0, 0)).toBe(1);
    uniforms.uBaseBounds.value.w = 1;
    expect(sample(0, 0)).toBe(2);
    uniforms.uMidBounds.value.w = 1;
    expect(sample(0, 0)).toBe(4);
    uniforms.uDetailBounds.value.w = 1;
    expect(sample(cell / 2, cell / 2)).toBeCloseTo(20);
    expect(sample(cell * 0.75, cell * 0.25)).toBeCloseTo(15);
    expect(sample(cell * 0.25, cell * 0.75)).toBeCloseTo(15);
    expect(sample(-cell / 2, -cell / 2)).toBeCloseTo(10);
  });

  it('interpolates the four adjacent DEM tile centers at a shared corner', () => {
    const geo = createGlobalGeoTransform(0, 0);
    const tiles = [100, 200, 300, 400].map((height) => new Float32Array(TILE_PX ** 2).fill(height));
    const cache = {
      peekDemCached: (_z: number, x: number, y: number) => tiles[y * 2 + x],
    };
    const step = EARTH_CIRCUMFERENCE_M / (2 * TILE_PX);
    const sample = (x: number, y: number) =>
      sampleGlobalDemFromCache(cache, geo, x * step, y * step, [1]);
    expect(sample(-0.5, -0.5)).toBeCloseTo(100);
    expect(sample(0, 0)).toBeCloseTo(250);
    expect(sample(0.25, 0)).toBeCloseTo(275);
    expect(sample(0.5, 0.5)).toBeCloseTo(400);
  });

  it('keeps a consistent tile snapshot while finer data loads between frame slices', () => {
    const geo = createGlobalGeoTransform(0, 0);
    const fine = new Float32Array(TILE_PX ** 2).fill(60);
    const coarse = new Float32Array(TILE_PX ** 2).fill(120);
    let available = false;
    const cache = {
      peekDemCached: (zoom: number, x: number) =>
        zoom === 9 ? coarse : available || x >= 512 ? fine : undefined,
    };
    const rect = { minX: -5_000, maxX: 5_000, minZ: -5_000, maxZ: 5_000 };
    const sample = createDemGridSampler(cache, geo, rect, 5, [10, 9]);
    const grid = new Float32Array(25);
    sample(grid, 0, 2);
    available = true;
    sample(grid, 2, 5);
    for (let row = 0; row < 5; row++) {
      expect(grid.slice(row * 5, row * 5 + 5)).toEqual(new Float32Array([120, 120, 60, 60, 60]));
    }
    createDemGridSampler(cache, geo, rect, 5, [10, 9])(grid, 0, 5);
    expect(grid.every((value) => value === 60)).toBe(true);
  });

  it('preserves shelf depths and seam normals across uneven staging slices', () => {
    const size = 17;
    const span = 320;
    const heights = Float32Array.from({ length: size * size }, (_, i) =>
      i % size === Math.floor(i / size) ? 12 : 0,
    );
    const scratch = new Float32Array(heights.length);
    const whole = heights.slice();
    const packed = new Uint16Array(heights.length * 4);
    const sliced = packed.slice();
    smoothUnderwaterCoastalShelf(whole, scratch, size, span);
    packDemGridToHalfFloat(whole, packed, size, span);
    scratch.fill(NaN);
    for (let row = 0; row < size; row += 5) {
      sweepShelfForward(heights, scratch, size, span, row, Math.min(row + 5, size));
    }
    for (let end = size; end > 0; end -= 5) {
      sweepShelfBackward(heights, scratch, size, span, Math.max(0, end - 5), end);
    }
    for (let row = 0; row < size; row += 5) {
      packDemGridToHalfFloat(heights, sliced, size, span, row, Math.min(row + 5, size));
    }
    expect(heights).toEqual(whole);
    expect(sliced).toEqual(packed);
    expect(heights[0]).toBe(12);
    expect(heights[1]).toBeLessThan(0);
    expect(heights[8]).toBeLessThan(heights[1]!);
  });

  it('indexes every clipmap vertex and leaves no unwritten trim triangles', () => {
    const geometry = createClipmapGeometry();
    const count = geometry.getAttribute('position').count;
    const index = geometry.index!.array;
    let largest = 0;
    let repeated = 0;
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!;
      const b = index[i + 1]!;
      const c = index[i + 2]!;
      largest = Math.max(largest, a, b, c);
      if (a === b || b === c || a === c) repeated++;
    }
    expect(largest).toBe(count - 1);
    expect(repeated).toBe(0);
    expect(geometry.getAttribute('aGridPos').count).toBe(count);
    expect(geometry.getAttribute('aRingMeta').count).toBe(count);
    geometry.dispose();
  });

  it('fits every Mercator latitude into the decoded tile caches at all flight levels', () => {
    for (const altitude of [4_000, 6_000, 12_000]) {
      const profile = detailProfile(altitude);
      for (let lat = 0; lat <= 85; lat += 0.5) {
        const geo = createGlobalGeoTransform(lat, 179.999);
        const layout = tileLayout(geo, profile);
        const count = (width: number, zoom: number) =>
          (Math.ceil(width * geo.normPerMeter * 2 ** zoom) + 1) ** 2;
        const ground =
          count(FAR_WINDOW_METERS, layout.far - 1) +
          count(FAR_WINDOW_METERS, layout.far) +
          count(MID_WINDOW_METERS, layout.mid) +
          count(profile.window, layout.detail);
        let color = ground + count(MID_WINDOW_METERS, layout.midColor);
        for (let z = layout.detail + 1; z <= layout.detailColor; z++)
          color += count(profile.window, z);
        expect(ground).toBeLessThan(DEM_CACHE_MAX_ENTRIES);
        expect(color).toBeLessThan(COLOR_CACHE_MAX_ENTRIES);
        expect(layout.detailColors.at(-1)).toBe(layout.detailColor);
      }
    }
  });

  it('retains covered parent tiles when high-resolution imagery is absent', () => {
    const antarctic = tileLayout(
      createGlobalGeoTransform(-65.083, -63.963),
      detailProfile(5000, 680),
    );
    expect(antarctic.detailColor).toBe(13);
    expect(antarctic.detailColors.at(-1)).toBe(antarctic.detailColor);
    expect(antarctic.detailDem).toContain(13);
    expect(new URL(ESRI_IMAGERY_URL(15, 334, 129)).searchParams.get('blankTile')).toBe('false');
  });

  it('prioritizes the horizon, de-duplicates overlapping jobs and respects negative cache entries', () => {
    const geo = createGlobalGeoTransform(46.58, 7.98);
    const layout = tileLayout(geo, detailProfile(7000));
    const cache = {
      peekDemCached: () => undefined,
      peekColorCached: () => undefined,
      isDemMissing: () => false,
      isColorMissing: () => false,
    };
    const first = collectFarTileJobs(geo, 0, 0, 1, 0, cache, layout, true);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((job) => job.z === layout.far - 1 && job.needDem && job.needColor)).toBe(
      true,
    );
    const far = collectFarTileJobs(geo, 0, 0, 1, 0, cache, layout, false);
    const mid = collectMidTileJobs(geo, 0, 0, 1, 0, cache, layout);
    expect(far).toHaveLength(32);
    expect(mid).toHaveLength(40);
    for (const jobs of [far, mid]) {
      const keys = jobs.map((job) => [job.z, job.x, job.y].join('/'));
      expect(new Set(keys).size).toBe(jobs.length);
      const priorities = jobs.map((job) => job.distSq);
      expect(priorities).toEqual(priorities.toSorted((a, b) => a - b));
    }
    const misses = { ...cache, isColorMissing: () => true };
    const heights = collectMidTileJobs(geo, 0, 0, 1, 0, misses, layout);
    expect(heights.length).toBeGreaterThan(0);
    expect(heights.every((job) => job.needDem && !job.needColor && job.z === layout.mid)).toBe(
      true,
    );
    expect(
      collectMidTileJobs(geo, 0, 0, 1, 0, { ...misses, isDemMissing: () => true }, layout),
    ).toEqual([]);
    const polar = createGlobalGeoTransform(89, 0);
    expect(collectMidTileJobs(polar, 0, 0, 1, 0, cache, layout)).toEqual([]);
    expect(collectFarTileJobs(polar, 0, 0, 1, 0, cache, layout, false)).toEqual([]);
    expect(collectDetailTileJobs(polar, 0, 0, 1, 0, 3600, cache, layout)).toEqual([]);
  });
  it('requests native-resolution imagery in the first batch and wraps at the dateline', () => {
    const cache = {
      peekDemCached: () => undefined,
      peekColorCached: () => undefined,
      isDemMissing: () => false,
      isColorMissing: () => false,
    };
    const geo = createGlobalGeoTransform(0, 179.999);
    const profile = detailProfile(4_000);
    const layout = tileLayout(geo, profile);
    const jobs = collectDetailTileJobs(geo, 0, 0, 0, -1, profile.window, cache, layout);
    expect(jobs.some((job) => job.z === 16 && job.needColor)).toBe(true);
    expect(jobs.some((job) => job.x === 0)).toBe(true);
    expect(jobs.some((job) => job.x === 2 ** job.z - 1)).toBe(true);
    expect(jobs.every((job) => job.x >= 0 && job.x < 2 ** job.z)).toBe(true);
  });
});

describe('Locked flight recording', () => {
  const geo = createGlobalGeoTransform(48.85, 2.29);
  const profile = takeProfile(6790);
  const layout = tileLayout(geo, profile);
  const slot = (windowMeters: number) => ({ targetCenterX: 0, targetCenterZ: 0, windowMeters });
  const args = [
    geo,
    layout,
    slot(FAR_WINDOW_METERS),
    slot(MID_WINDOW_METERS),
    slot(profile.window),
  ] as const;

  it('retains the selected map scale across the live zoom threshold and bounds its memory', () => {
    expect(detailProfile(7000, 3970)).not.toEqual(detailProfile(7000, 3971));
    expect(layout.detailColor).toBe(16);
    for (const span of [919, 28001, Infinity, NaN])
      expect(() => takeProfile(span)).toThrow(RangeError);
    for (const span of [920, 5700, 6790, 9800, 22200, 28000]) {
      for (const latitude of [0, 29, 48, 67.94, 84.99, -71]) {
        const origin = createGlobalGeoTransform(latitude, 179.999);
        const config = tileLayout(origin, takeProfile(span));
        const seen = captureCoverage(origin, config, args[2], args[3], slot(span), {
          getDemCached: () => undefined,
          getColorCached: () => undefined,
          isFallbackDem: () => false,
          isFallbackColor: () => false,
        });
        expect(seen.dem).toBeLessThan(DEM_CACHE_MAX_ENTRIES);
        expect(seen.imagery).toBeLessThan(COLOR_CACHE_MAX_ENTRIES);
        expect(seen.missingDem.length).toBe(seen.dem);
        expect(seen.missingColor.length).toBe(seen.imagery);
      }
    }
  });

  it('retries only missing or synthetic tiles, bypassing the live negative cache', async () => {
    const synthetic = new Float32Array(1);
    const real = new Float32Array([20]);
    const image = {} as ColorTileImage;
    const fallback = {} as ColorTileImage;
    let colorReady = false,
      demReady = false;
    const requests: string[] = [];
    const source = {
      drain: async () => {},
      getDemCached: (z: number) => (!demReady && z === layout.detail ? synthetic : real),
      getColorCached: (z: number, x: number) =>
        !colorReady && z === layout.detailColor ? (x % 2 ? fallback : undefined) : image,
      isFallbackDem: (v: Float32Array) => v === synthetic,
      isFallbackColor: (v: ColorTileImage) => v === fallback,
      async loadDemTile(
        _g: typeof geo,
        z: number,
        x: number,
        y: number,
        _timeout: number,
        fake?: boolean,
        force?: boolean,
      ) {
        if (force && !fake) demReady = true;
        requests.push('d' + [z, x, y].join('/'));
        return real;
      },
      async loadColorTile(
        _g: typeof geo,
        z: number,
        x: number,
        y: number,
        _timeout: number,
        fake?: boolean,
        force?: boolean,
      ) {
        if (force && !fake) colorReady = true;
        requests.push('c' + [z, x, y].join('/'));
        return image;
      },
    };
    const before = captureCoverage(...args, source);
    expect(before.missingDem.length).toBeGreaterThan(0);
    expect(before.missingColor.length).toBeGreaterThan(0);
    await expect(resolveCoverage(...args, source, () => false)).rejects.toThrow('moved');
    expect(requests).toHaveLength(0);
    const result = await resolveCoverage(...args, source, () => true);
    expect(result).toEqual({ dem: before.dem, imagery: before.imagery, repaired: true });
    expect(requests.length).toBe(before.missingDem.length + before.missingColor.length);
    expect(new Set(requests).size).toBe(requests.length);
    expect((await resolveCoverage(...args, source, () => true)).repaired).toBe(false);
    expect(() =>
      captureCoverage(createGlobalGeoTransform(89, 1), layout, args[2], args[3], args[4], source),
    ).toThrow('Mercator');
  });
});
