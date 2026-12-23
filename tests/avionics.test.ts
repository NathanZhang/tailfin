import { computeActiveNavSolution, NM_TO_METERS } from '@/avionics/canvas-primitives';
import { drawPfdTopBanner } from '@/avionics/pfd-overlays';
import { createSyntheticVision, createWeatherSweep } from '@/avionics/synthetic-vision';
import { GRAND_TOUR_WAYPOINTS } from '@/config/regions.catalog';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

function instrumentCanvas() {
  const context = {
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
    putImageData: vi.fn<CanvasRenderingContext2D['putImageData']>(),
    drawImage: vi.fn<CanvasRenderingContext2D['drawImage']>(),
  };
  const buffer = { width: 0, height: 0, getContext: () => context };
  vi.stubGlobal('document', { createElement: () => buffer });
  return { buffer, context, display: context as unknown as CanvasRenderingContext2D };
}

describe('Cirrus instrument displays', () => {
  it('follows the flight heading and reuses the heightfield across faster attitude updates', () => {
    const { buffer, context, display } = instrumentCanvas();
    const t = createInitialTelemetry('swiss-alps', 0.7);
    let samples = 0;
    let east = 0;
    let north = 0;
    const terrain = createSyntheticVision((x, z) => {
      samples++;
      east += x - t.posX;
      north -= z - t.posZ;
      return 0;
    });
    t.headingDeg = 0;
    terrain.draw(display, t, 1);
    expect(north).toBeGreaterThan(0);
    expect(Math.abs(east / north)).toBeLessThan(1e-5);
    const initialSamples = samples;
    terrain.draw(display, t, 1.05);
    expect(samples).toBe(initialSamples);
    expect(context.drawImage).toHaveBeenCalledTimes(2);
    east = north = 0;
    t.headingDeg = 90;
    terrain.draw(display, t, 1.25);
    expect(east).toBeGreaterThan(0);
    expect(Math.abs(north / east)).toBeLessThan(1e-5);
    terrain.draw(display, t, 0);
    expect(context.putImageData).toHaveBeenCalledTimes(3);
    terrain.dispose();
    expect(buffer.width * buffer.height).toBe(0);
  });

  it('blends the edge of synthetic terrain into the horizon background in a steep dive', () => {
    const { buffer, context, display } = instrumentCanvas();
    const frame = createInitialTelemetry('swiss-alps', 0.7);
    frame.pitchDeg = -80;
    const terrain = createSyntheticVision(() => 0);
    terrain.draw(display, frame, 1);
    const data = context.putImageData.mock.calls[0]![0].data;
    const opacity = (rows: number) => data[data.length - 1 - rows * buffer.width * 4]!;
    expect(opacity(0)).toBe(0);
    expect(opacity(4)).toBeGreaterThan(0);
    expect(opacity(4)).toBeLessThan(opacity(12));
    terrain.dispose();
  });

  it('samples weather incrementally, clears old returns on relocation, and skips dry skies', () => {
    const { context, display } = instrumentCanvas();
    const sample = vi.fn<Parameters<typeof createWeatherSweep>[0]>(() => 0.85);
    const radar = createWeatherSweep(sample);
    const t = createInitialTelemetry('sf-bay', 0.7);
    t.weather = 'sky-clear';
    radar.draw(display, t, 0, 1);
    expect(sample).not.toHaveBeenCalled();
    t.weather = 'thunderstorm';
    radar.draw(display, t, 1, 1);
    expect(sample.mock.calls.length).toBeGreaterThan(0);
    expect(sample.mock.calls.length).toBeLessThanOrEqual(256);
    context.clearRect.mockClear();
    t.posX += 120;
    radar.draw(display, t, 1.05, 1);
    expect(context.clearRect).not.toHaveBeenCalled();
    t.posX += 32000;
    radar.draw(display, t, 1.1, 1);
    expect(context.clearRect).toHaveBeenCalledOnce();
    t.locationLabel = 'Lake Geneva';
    radar.draw(display, t, 1.15, 1);
    expect(context.clearRect).toHaveBeenCalledTimes(2);
    radar.dispose();
  });

  it('uses the active fix index and keeps heading hold independent of the moving origin', () => {
    const t = createInitialTelemetry('swiss-alps', 0.7);
    const fix = GRAND_TOUR_WAYPOINTS[2]!;
    t.activeWaypoint = fix.name;
    t.tourWaypointIndex = 2;
    t.posX = fix.x - NM_TO_METERS;
    t.posZ = fix.z;
    expect(computeActiveNavSolution(t)).toMatchObject({
      mode: 'GPS',
      waypointName: 'WPT03',
      bearingDeg: 90,
      distanceNm: 1,
    });

    t.tourWaypointIndex = null;
    t.locationLabel = fix.name;
    t.headingDeg = 328;
    for (const x of [-23000, 0, 29000]) {
      t.posX = x;
      expect(computeActiveNavSolution(t)).toMatchObject({
        mode: 'HDG',
        waypointName: fix.name,
        bearingDeg: 328,
        distanceNm: null,
      });
    }
  });

  it('annunciates manual and coupled flight independently from altitude selection', () => {
    const t = createInitialTelemetry('swiss-alps', 0.7);
    const nav = computeActiveNavSolution(t);
    const labels: string[] = [];
    const ctx = {
      fillText: (label: string) => labels.push(label),
      fillRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
    } as unknown as CanvasRenderingContext2D;
    drawPfdTopBanner(ctx, 512, 0, t, nav, false);
    expect(labels.some((label) => label.startsWith('MANUAL'))).toBe(true);
    expect(labels.some((label) => label.startsWith('AP '))).toBe(false);
    labels.length = 0;
    drawPfdTopBanner(ctx, 512, 1, t, nav, true);
    expect(labels.some((label) => label.startsWith('AP '))).toBe(true);
  });
});
