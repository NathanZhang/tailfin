import * as THREE from 'three/webgpu';
import { GRAND_TOUR_WAYPOINTS, WORLD_ATLAS_BOUNDS } from '@/config/regions.catalog';
import type { FlightTelemetry, SatelliteMapSource } from '@/contracts';

export const SCREEN_W = 1024;
export const SCREEN_H = 640;
export const UPDATE_INTERVAL_SEC = 1 / 20;

const FALLBACK_TOPO_SIZE = 256;
export const NM_TO_METERS = 1852;
export const DEG_TO_RAD = Math.PI / 180;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function pad3(n: number): string {
  const rounded = ((Math.round(n) % 360) + 360) % 360;
  const display = rounded === 0 ? 360 : rounded;
  return String(display).padStart(3, '0');
}

export function createScreenCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('[g1000Avionics] Unable to acquire 2D canvas context.');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return { canvas, ctx, texture };
}

export function buildFallbackTopoCanvas(
  sampleElevation?: (x: number, z: number) => number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FALLBACK_TOPO_SIZE;
  canvas.height = FALLBACK_TOPO_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (!sampleElevation) {
    ctx.fillStyle = '#082042';
    ctx.fillRect(0, 0, FALLBACK_TOPO_SIZE, FALLBACK_TOPO_SIZE);
    return canvas;
  }

  const img = ctx.createImageData(FALLBACK_TOPO_SIZE, FALLBACK_TOPO_SIZE);
  const data = img.data;
  const spanX = WORLD_ATLAS_BOUNDS.maxX - WORLD_ATLAS_BOUNDS.minX;
  const spanZ = WORLD_ATLAS_BOUNDS.maxZ - WORLD_ATLAS_BOUNDS.minZ;
  const stepX = spanX / FALLBACK_TOPO_SIZE;
  const stepZ = spanZ / FALLBACK_TOPO_SIZE;
  const heights = new Float32Array(FALLBACK_TOPO_SIZE * FALLBACK_TOPO_SIZE);

  for (let py = 0; py < FALLBACK_TOPO_SIZE; py += 1) {
    const wz = WORLD_ATLAS_BOUNDS.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < FALLBACK_TOPO_SIZE; px += 1) {
      const wx = WORLD_ATLAS_BOUNDS.minX + (px + 0.5) * stepX;
      heights[py * FALLBACK_TOPO_SIZE + px] = sampleElevation(wx, wz);
    }
  }

  for (let py = 0; py < FALLBACK_TOPO_SIZE; py += 1) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(FALLBACK_TOPO_SIZE - 1, py + 1);
    for (let px = 0; px < FALLBACK_TOPO_SIZE; px += 1) {
      const idx = py * FALLBACK_TOPO_SIZE + px;
      const h = heights[idx] ?? 0;

      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(FALLBACK_TOPO_SIZE - 1, px + 1);
      const dhdx =
        ((heights[py * FALLBACK_TOPO_SIZE + px1] ?? h) -
          (heights[py * FALLBACK_TOPO_SIZE + px0] ?? h)) /
        (2 * stepX);
      const dhdz =
        ((heights[py1 * FALLBACK_TOPO_SIZE + px] ?? h) -
          (heights[py0 * FALLBACK_TOPO_SIZE + px] ?? h)) /
        (2 * stepZ);

      const nx = -dhdx * 2.4;
      const ny = 1.0;
      const nz = -dhdz * 2.4;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const shade = clamp(0.62 + (nx * -0.58 + ny * 0.64 + nz * -0.5) * invLen * 0.58, 0.42, 1.24);

      let r = 8;
      let g = 32;
      let b = 66;

      if (h <= 0.5) {
        const shoal = clamp(1 - Math.abs(h) / 30, 0, 1);
        r = 8 + shoal * 15;
        g = 32 + shoal * 48;
        b = 66 + shoal * 44;
      } else if (h < 350) {
        const t = h / 350;
        r = 36 + t * 24;
        g = 84 + t * 20;
        b = 46 - t * 6;
      } else if (h < 1400) {
        const t = (h - 350) / 1050;
        r = 60 + t * 48;
        g = 104 - t * 14;
        b = 40 + t * 8;
      } else if (h < 2500) {
        const t = (h - 1400) / 1100;
        r = 108 + t * 46;
        g = 90 + t * 36;
        b = 48 + t * 42;
      } else {
        const t = clamp((h - 2500) / 1600, 0, 1);
        r = 166 + t * 64;
        g = 178 + t * 58;
        b = 192 + t * 50;
      }

      const appliedShade = h <= 0.5 ? 1.0 : shade;
      const outIdx = idx * 4;
      data[outIdx] = clamp(Math.round(r * appliedShade), 0, 255);
      data[outIdx + 1] = clamp(Math.round(g * appliedShade), 0, 255);
      data[outIdx + 2] = clamp(Math.round(b * appliedShade), 0, 255);
      data[outIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export interface ActiveNavSolution {
  readonly waypointName: string;
  readonly distanceNm: number | null;
  readonly bearingDeg: number;
  readonly mode: 'GPS' | 'HDG';
}

export function tourFixLabel(index: number): string {
  return 'WPT' + String(index + 1).padStart(2, '0');
}

export function computeActiveNavSolution(telemetry: FlightTelemetry): ActiveNavSolution {
  const index = telemetry.tourWaypointIndex;
  const target = index === null ? undefined : GRAND_TOUR_WAYPOINTS[index];
  if (index !== null && target) {
    const dx = target.x - telemetry.posX;
    const dz = target.z - telemetry.posZ;
    return {
      waypointName: tourFixLabel(index),
      distanceNm: Math.hypot(dx, dz) / NM_TO_METERS,
      bearingDeg: ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360,
      mode: 'GPS',
    };
  }

  return {
    waypointName: (telemetry.locationLabel || telemetry.activeWaypoint || 'GLOBAL')
      .trim()
      .slice(0, 18)
      .toUpperCase(),
    distanceNm: null,
    bearingDeg: telemetry.headingDeg,
    mode: 'HDG',
  };
}

export function hasDrawableDimensions(
  image: SatelliteMapSource['image'],
): image is HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap {
  return 'width' in image && 'height' in image && image.width > 0 && image.height > 0;
}

export function drawSoftkeyBar(ctx: CanvasRenderingContext2D, labels: readonly string[]): void {
  const y = 608;
  const h = 32;
  const keyW = SCREEN_W / labels.length;
  ctx.fillStyle = '#060a12';
  ctx.fillRect(0, y, SCREEN_W, h);
  ctx.strokeStyle = 'rgba(175, 206, 244, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(SCREEN_W, y);
  ctx.stroke();

  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < labels.length; i += 1) {
    const x = i * keyW;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.stroke();
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(labels[i] ?? '', x + keyW * 0.5, y + h * 0.5 + 1);
  }
}

export function drawArcGauge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  frac: number,
  title: string,
  valueText: string,
  accentColor: string,
  redlineFrac: number,
): void {
  const startAngle = Math.PI * 0.82;
  const sweepAngle = Math.PI * 1.36;
  const endAngle = startAngle + sweepAngle;
  const valAngle = startAngle + clamp(frac, 0, 1) * sweepAngle;

  ctx.lineWidth = 9;
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle);
  ctx.stroke();

  ctx.strokeStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle + sweepAngle * 0.25, startAngle + sweepAngle * redlineFrac);
  ctx.stroke();

  ctx.strokeStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle + sweepAngle * redlineFrac, endAngle);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(valAngle);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(radius + 3, 0);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, cx, cy - 12);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(valueText, cx, cy + 18);
}

export function drawHorizontalBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  valueText: string,
  frac: number,
  color: string,
): void {
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(label, x, y + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(valueText, x + w, y + 8);

  const barY = y + 20;
  const barH = 10;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x, barY, w, barH);
  ctx.fillStyle = color;
  ctx.fillRect(x, barY, w * clamp(frac, 0.04, 1), barH);

  const pipX = x + w * clamp(frac, 0.04, 0.98);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(pipX - 2, barY - 2, 4, barH + 4);
}
