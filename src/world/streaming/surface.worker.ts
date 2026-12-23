import { BRIDGES, gateSection, isBridge, tileSites } from '../landmarks/landmark-sites';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import {
  SURFACE_SIZE,
  encodeShoreDistance,
  surfaceEndpoint,
  type SurfaceTile,
} from './surface-tiles';

const canvas = new OffscreenCanvas(SURFACE_SIZE, SURFACE_SIZE);
const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
const streets = new Map<string, readonly [width: number, power: number]>([
  ['motorway', [29, 0.95]],
  ['trunk', [23, 0.88]],
  ['primary', [18, 0.77]],
  ['secondary', [14, 0.64]],
  ['tertiary', [12, 0.5]],
  ['minor', [8, 0.32]],
  ['service', [6, 0.21]],
]);

function trace(feature: VectorTileFeature, close: boolean) {
  const path = new Path2D();
  const scale = SURFACE_SIZE / feature.extent;
  for (const points of feature.loadGeometry()) {
    const first = points[0];
    if (!first) continue;
    path.moveTo(first.x * scale, first.y * scale);
    for (let i = 1; i < points.length; i++) {
      const p = points[i]!;
      path.lineTo(p.x * scale, p.y * scale);
    }
    if (close) path.closePath();
  }
  return path;
}

function rasterize(tile: SurfaceTile, bytes: ArrayBuffer) {
  if (!ctx) return;
  const { water, transportation } = new VectorTile(new PbfReader(new Uint8Array(bytes))).layers;
  const px = SURFACE_SIZE / tile.meters;
  ctx.clearRect(0, 0, SURFACE_SIZE, SURFACE_SIZE);
  ctx.fillStyle = '#ff0000';
  if (water)
    for (let i = 0; i < water.length; i++) {
      const feature = water.feature(i);
      if (
        feature.type !== 3 ||
        feature.properties['intermittent'] ||
        feature.properties['brunnel'] === 'tunnel'
      )
        continue;
      ctx.fill(trace(feature, true), 'evenodd');
    }
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  if (transportation)
    for (let i = 0; i < transportation.length; i++) {
      const feature = transportation.feature(i);
      const props = feature.properties;
      const street = streets.get(String(props['class']));
      if (feature.type !== 2 || !street || props['brunnel'] === 'tunnel' || props['indoor'])
        continue;
      const path = trace(feature, false);
      const [width, power] = street;
      const bridge = props['brunnel'] === 'bridge';
      const deck = width * (props['oneway'] && !bridge ? 0.6 : 1);
      ctx.strokeStyle = `rgb(0 ${Math.round(power * 47)} ${bridge ? 255 : 0})`;
      ctx.lineWidth = Math.max(1.1, deck * px);
      ctx.stroke(path);
      ctx.strokeStyle = `rgb(0 ${Math.round(power * 202)} 0)`;
      ctx.lineWidth = Math.max(1.06, (bridge ? 16 : 12) * px);
      ctx.setLineDash([0.1, px * (bridge ? 51 : 36 + 23 * (1 - power))]);
      ctx.stroke(path);
      ctx.setLineDash([]);
    }
  for (const { id, x, z } of tileSites(tile.key, tile.meters)) {
    if (!isBridge(id)) continue;
    const { angle, span, width } = BRIDGES[id];
    ctx.save();
    ctx.globalCompositeOperation = 'darken';
    ctx.translate(x * px, z * px);
    ctx.rotate(angle);
    ctx.lineWidth = width * px;
    ctx.strokeStyle = '#ff0000';
    ctx.lineCap = 'butt';
    const route = new Path2D();
    if (id === 'gate') {
      for (let i = -75; i <= 73; i++) {
        const [dx, , dz] = gateSection((i * span) / 144);
        route.lineTo(dx * px, dz * px);
      }
    } else {
      route.moveTo(0, (-span * px) / 2);
      route.lineTo(0, (span * px) / 2);
    }
    ctx.stroke(route);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
  const pixels = ctx.getImageData(0, 0, SURFACE_SIZE, SURFACE_SIZE).data;
  encodeShoreDistance(pixels, SURFACE_SIZE, tile.meters);
  globalThis.postMessage(
    { tile, pixels, urban: (transportation?.length ?? 0) > 68 },
    { transfer: [pixels.buffer] },
  );
}

let endpoint: string | null = null;
let controller = new AbortController();

async function load(tiles: SurfaceTile[], signal: AbortSignal) {
  const request = (url: string) =>
    fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      credentials: 'omit',
      redirect: 'error',
    });
  if (!endpoint) {
    const meta = await request('https://tiles.openfreemap.org/planet');
    if (!meta.ok || signal.aborted) return;
    endpoint = surfaceEndpoint(await meta.json());
  }
  const root = endpoint;
  if (!root || signal.aborted) return;
  async function next() {
    while (!signal.aborted) {
      const tile = tiles.shift();
      if (!tile) return;
      try {
        const response = await request(root + tile.key + '.pbf');
        if (!response.ok || signal.aborted) continue;
        const bytes = await response.arrayBuffer();
        if (!signal.aborted && bytes.byteLength < 6_000_000) rasterize(tile, bytes);
      } catch {}
    }
  }
  await Promise.all([next(), next()]);
}

globalThis.addEventListener('message', ({ data }: MessageEvent<SurfaceTile[]>) => {
  controller.abort();
  controller = new AbortController();
  if (data.length) void load(data, controller.signal).catch(() => {});
});
