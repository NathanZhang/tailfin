import { resolveWeatherStyle } from '@/config/weather.presets';
import type { AtmosphereCloudsHandle, FlightTelemetry } from '@/contracts';
import { clamp, DEG_TO_RAD, NM_TO_METERS } from './canvas-primitives';

export const PITCH_PX_PER_DEGREE = 9.2;
const PFD_SCALE = 6;
const FOCAL_LENGTH = PITCH_PX_PER_DEGREE / DEG_TO_RAD / PFD_SCALE;
const WIDTH = 224;
const HEIGHT = 200;
const DEPTH_SLICES = 80;
const HORIZON = 78;
const RADAR_SIZE = 64;
const RADAR_RADIUS_M = 35 * NM_TO_METERS;

function createBuffer(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create flight display image buffer.');
  return { canvas, ctx, image: ctx.createImageData(width, height) };
}

export function createSyntheticVision(sampleElevation: (x: number, z: number) => number) {
  const { canvas, image, ctx } = createBuffer(WIDTH, HEIGHT);
  const skyline = new Int16Array(WIDTH);
  const previous = new Float32Array(WIDTH);
  let updated = -1;
  let location: string | undefined;

  function refresh(t: FlightTelemetry) {
    const heading = t.headingDeg * DEG_TO_RAD;
    const east = Math.sin(heading);
    const north = Math.cos(heading);
    const pixels = image.data;
    pixels.fill(0);
    skyline.fill(HEIGHT);
    const near = clamp(t.aglFt * 0.15, 100, 5700);
    const ratio = Math.pow(62000 / near, 1 / DEPTH_SLICES);
    let distance = near;
    for (let row = 0; row <= DEPTH_SLICES; row++, distance *= ratio) {
      const spacing = distance / FOCAL_LENGTH;
      const dx = north * spacing;
      const dz = east * spacing;
      const x = t.posX + east * distance - (WIDTH - 1) * 0.5 * dx;
      const z = t.posZ - north * distance - (WIDTH - 1) * 0.5 * dz;
      const opacity = 245 * clamp((63500 - distance) / 24500, 0, 1);
      let left = 0;
      for (let col = 0; col < WIDTH; col++) {
        const terrain = Math.max(0, sampleElevation(x + col * dx, z + col * dz));
        const top = Math.max(0, Math.round(HORIZON + (t.posY - terrain) / spacing));
        const lateral = col ? (terrain - left) / spacing : 0;
        const forward = row ? (terrain - previous[col]!) / (distance - distance / ratio) : 0;
        previous[col] = left = terrain;
        const bottom = skyline[col]!;
        if (top >= bottom) continue;
        skyline[col] = top;
        const slope = clamp(0.83 + lateral * 0.48 + forward * 0.4, 0.56, 1.1);
        const snow = clamp((terrain - 2300) / 2000, 0, 1);
        const sea = terrain < 0.5;
        const r = sea ? 17 : (115 + snow * 62) * slope;
        const g = sea ? 68 : (82 + snow * 70) * slope;
        const b = sea ? 116 : (47 + snow * 91) * slope;
        for (let y = top; y < bottom; y++) {
          const i = (y * WIDTH + col) * 4;
          pixels[i] = r;
          pixels[i + 1] = g;
          pixels[i + 2] = b;
          const edgeFade = Math.min(1, y / 12, (HEIGHT - 1 - y) / 12);
          pixels[i + 3] = opacity * edgeFade;
        }
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  return {
    draw(display: CanvasRenderingContext2D, t: FlightTelemetry, elapsed: number) {
      if (t.locationLabel !== location || elapsed < updated || elapsed - updated >= 0.18) {
        location = t.locationLabel;
        refresh(t);
        updated = elapsed;
      }
      display.drawImage(
        canvas,
        (-WIDTH * PFD_SCALE) / 2,
        -HORIZON * PFD_SCALE,
        WIDTH * PFD_SCALE,
        HEIGHT * PFD_SCALE,
      );
    },
    dispose() {
      canvas.width = canvas.height = 0;
    },
  };
}

export function createWeatherSweep(sampleDensity: AtmosphereCloudsHandle['sampleCloudDensityCPU']) {
  const { canvas, image, ctx } = createBuffer(RADAR_SIZE, RADAR_SIZE);
  let nextRow = 0;
  let nextScan = 0;
  let centerX = 0;
  let centerZ = 0;
  let lastElapsed = 0;
  let lastWeather: FlightTelemetry['weather'] | undefined;
  let location: string | undefined;

  function sweep(t: FlightTelemetry, elapsed: number) {
    if (elapsed < nextScan) return;
    const style = resolveWeatherStyle(t.weather);
    const altitude = style.cloudBase + (style.cloudTop - style.cloudBase) * 0.34;
    const half = RADAR_SIZE / 2;
    const data = image.data;
    const lastRow = nextRow + 4;
    for (let j = nextRow; j < lastRow; j++) {
      for (let i = 0; i < RADAR_SIZE; i++) {
        const u = (i + 0.5 - half) / half;
        const v = (j + 0.5 - half) / half;
        const radiusSq = u * u + v * v;
        if (radiusSq > 1) continue;
        const x = centerX + u * RADAR_RADIUS_M;
        const z = centerZ + v * RADAR_RADIUS_M;
        const strength = sampleDensity(x, altitude, z, elapsed) * style.rainIntensity;
        const offset = (j * RADAR_SIZE + i) * 4;
        data[offset] = strength < 0.42 ? 29 : 247;
        data[offset + 1] = strength < 0.78 ? 211 : 57;
        data[offset + 2] = strength > 0.94 ? 210 : 55;
        data[offset + 3] =
          116 * clamp((strength - 0.08) * 2, 0, 1) * clamp((1 - radiusSq) * 5, 0, 1);
      }
    }
    ctx.putImageData(image, 0, 0, 0, nextRow, RADAR_SIZE, 4);
    nextRow = lastRow % RADAR_SIZE;
    if (nextRow === 0) nextScan = elapsed + 0.65;
  }

  return {
    draw(
      display: CanvasRenderingContext2D,
      t: FlightTelemetry,
      elapsed: number,
      pxPerMeter: number,
    ) {
      if (
        elapsed < lastElapsed ||
        t.weather !== lastWeather ||
        t.locationLabel !== location ||
        Math.hypot(t.posX - centerX, t.posZ - centerZ) > 1500
      ) {
        nextRow = 0;
        nextScan = 0;
        lastWeather = t.weather;
        location = t.locationLabel;
        centerX = t.posX;
        centerZ = t.posZ;
        ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
      }
      lastElapsed = elapsed;
      if (resolveWeatherStyle(t.weather).rainIntensity <= 0) return;
      sweep(t, elapsed);
      const radius = RADAR_RADIUS_M * pxPerMeter;
      display.drawImage(
        canvas,
        (centerX - t.posX) * pxPerMeter - radius,
        (centerZ - t.posZ) * pxPerMeter - radius,
        radius * 2,
        radius * 2,
      );
    },
    dispose() {
      canvas.width = canvas.height = 0;
    },
  };
}
