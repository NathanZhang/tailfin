import {
  abs,
  clamp,
  dot,
  exp,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { hash21TSL, vnoise2TSL } from './terrain-geometry';
import * as THREE from 'three/webgpu';
import { createGlobalGeoTransform, isValidTileY, wrapTileX } from '../geo-math';
import type { SurfaceMap } from '../streaming/surface-map';
import { TILE_PX } from '../world-constants';

const GRID = 3;
const PIXELS = GRID * TILE_PX;
const GIBS =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Night_Lights/default/2016-01-01/GoogleMapsCompatible_Level8';

export function nightLightWindow(lat: number, lon: number) {
  const geo = createGlobalGeoTransform(lat, lon);
  const zoom = Math.min(8, Math.floor(Math.log2(1 / (105_000 * geo.normPerMeter))));
  const scale = 2 ** zoom;
  const x = geo.normX0 * scale;
  const y = geo.normY0 * scale;
  const left = Math.floor(x) - 1;
  const top = Math.floor(y) - 1;
  return {
    zoom,
    left,
    top,
    u: (x - left) / GRID,
    v: (y - top) / GRID,
    uvScale: (geo.normPerMeter * scale) / GRID,
  };
}

export function createNightLights() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const ctx = canvas.getContext('2d');
  const mosaic = new THREE.CanvasTexture(canvas);
  mosaic.flipY = false;
  mosaic.generateMipmaps = false;
  mosaic.minFilter = THREE.LinearFilter;
  const bounds = uniform(new THREE.Vector3());
  let controller: AbortController | null = null;
  let lastWindow = '';
  let ready = Promise.resolve(0);

  async function draw(url: string, x: number, y: number, signal: AbortSignal) {
    try {
      const response = await fetch(url, { signal, credentials: 'omit' });
      if (!response.ok || signal.aborted) return false;
      const bitmap = await createImageBitmap(await response.blob());
      try {
        if (!signal.aborted) {
          ctx?.drawImage(bitmap, x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
          mosaic.needsUpdate = true;
          return true;
        }
      } finally {
        bitmap.close();
      }
      return false;
    } catch {
      return false;
    }
  }

  function refresh(lat: number, lon: number) {
    const { zoom, left, top, u, v, uvScale } = nightLightWindow(lat, lon);
    bounds.value.set(u, v, uvScale);
    const key = [zoom, left, top].join('/');
    if (lastWindow === key || !ctx) return;
    lastWindow = key;
    controller?.abort();
    controller = new AbortController();
    ctx.clearRect(0, 0, PIXELS, PIXELS);
    mosaic.needsUpdate = true;
    const tiles = [];
    for (const y of [1, 0, 2]) {
      if (!isValidTileY(top + y, zoom)) continue;
      for (const x of [1, 0, 2]) {
        const url = `${GIBS}/${zoom}/${top + y}/${wrapTileX(left + x, zoom)}.png`;
        tiles.push(draw(url, x, y, controller.signal));
      }
    }
    ready = Promise.all(tiles).then((result) => (result.every(Boolean) ? result.length : -1));
  }
  return {
    async prepareCapture(lat: number, lon: number) {
      for (let i = 0; i < 3; i++) {
        const count = await ready;
        if (count >= 0) return count;
        if (i === 2) break;
        lastWindow = '';
        refresh(lat, lon);
      }
      throw new Error('Missing night light tiles');
    },
    texture: mosaic,
    bounds,
    refresh,
    dispose() {
      controller?.abort();
      mosaic.dispose();
      canvas.width = canvas.height = 1;
    },
  };
}

export type NightLights = ReturnType<typeof createNightLights>;

type Scalar = THREE.Node<'float'>;
type Pair = THREE.Node<'vec2'>;

function lamps(xz: Pair, footprint: Scalar, spacing: number, radius: number) {
  const grid = xz.div(spacing);
  const cell = floor(grid).toConst();
  const position = vec2(hash21TSL(cell), hash21TSL(cell.add(vec2(139, 49)))).sub(0.5);
  const delta = fract(grid).sub(0.5).sub(position.mul(0.62)).mul(spacing);
  const d2 = dot(delta, delta);
  const r2 = radius * radius;
  const variance = footprint.mul(footprint).mul(0.18).add(r2).toConst();
  const point = exp(d2.negate().div(variance)).mul(r2).div(variance);
  const unresolved = smoothstep(float(spacing * 0.23), float(spacing * 0.72), footprint);
  return mix(point, float((Math.PI * r2) / (spacing * spacing)), unresolved);
}

export function nightEmission(input: {
  mapped: ReturnType<SurfaceMap['sample']>;
  surface: SurfaceMap;
  lights: NightLights;
  xz: Pair;
  gradient: Pair;
  footprint: Scalar;
  luma: Scalar;
  chroma: Scalar;
  slope: Scalar;
  sunY: Scalar;
}) {
  const { lights, xz, gradient, footprint, luma, chroma, slope, sunY } = input;
  const uv = xz.mul(lights.bounds.z).add(lights.bounds.xy);
  const radiance = texture(lights.texture, uv).level(float(0)).a;
  const dusk = smoothstep(float(-0.125), float(0.025), sunY).oneMinus();
  const network = input.surface.sample(xz, 5.2);
  const city = smoothstep(float(0.007), float(0.033), network.lamps);
  const settlement = max(radiance, city.mul(0.51));
  const strength = settlement.mul(dusk).mul(smoothstep(float(0.69), float(0.95), slope));
  const masonry = smoothstep(float(0.046), float(0.25), luma).mul(
    smoothstep(float(0.24), float(0.58), chroma).oneMinus(),
  );
  const boundaries = smoothstep(float(0.018), float(0.12), abs(gradient.x).add(abs(gradient.y)));
  const developed = masonry.mul(0.61).add(boundaries.mul(0.38)).add(0.012).toConst();
  const sodium = vec3(1, 0.405, 0.092);
  const warmWhite = vec3(1, 0.76, 0.52);
  const district = vnoise2TSL(xz.mul(0.00185));
  const kind = smoothstep(float(0.18), float(0.82), district);
  const street = mix(sodium, warmWhite, kind);
  const white = smoothstep(float(0.54), float(0.82), vnoise2TSL(xz.mul(0.009)));
  const windows = mix(warmWhite, vec3(0.51, 0.75, 1), white);
  const streetLights = lamps(xz, footprint, 40, 3.2);
  const buildings = lamps(
    vec2(xz.x.add(xz.y.mul(0.57)), xz.y.sub(xz.x.mul(0.57))),
    footprint,
    25,
    1.35,
  );
  const streetLight = street.mul(streetLights.mul(2.45).add(0.036));
  const windowLight = windows.mul(buildings.mul(2.2).add(0.024)).mul(masonry);
  const { lamps: road, weight, bridge } = input.mapped;
  const streetTint = mix(street, vec3(1, 0.59, 0.27), bridge.mul(0.78));
  const lanes = streetTint
    .mul(road.mul(road.add(0.38)))
    .mul(mix(float(0.55), float(1.12), district));
  const local = windowLight.mul(0.78).add(streetLight.mul(0.14)).mul(developed).add(lanes);
  return mix(streetLight.add(windowLight).mul(developed), local, weight).mul(strength);
}

export function nightWaterReflection(input: {
  surface: SurfaceMap;
  lights: NightLights;
  xz: Pair;
  view: THREE.Node<'vec3'>;
  sunY: Scalar;
  midMap: THREE.CanvasTexture;
  midUV: Pair;
  midScale: Scalar;
  weight: Scalar;
}) {
  const { lights, xz, view, sunY, midMap, midUV, midScale, weight } = input;
  const slope = max(view.y, float(0.075));
  const coast = float(0).toVar();
  for (const [height, contribution] of [
    [20, 0.43],
    [58, 0.32],
    [158, 0.18],
    [345, 0.07],
  ] as const) {
    const delta = view.xz.mul(-height).div(slope);
    const at = midUV.add(delta.mul(midScale));
    const shore = texture(midMap, at).level(float(0.5)).rgb;
    const dry = smoothstep(float(0.032), float(0.14), shore.r).mul(
      smoothstep(float(0.02), float(0.11), shore.g.sub(shore.r)).oneMinus(),
    );
    const uv = xz.add(delta).mul(lights.bounds.z).add(lights.bounds.xy);
    const lamp = texture(lights.texture, uv).level(float(0)).a;
    const mapped = input.surface.sample(xz.add(delta), 1.6);
    const shoreline = max(
      dry.mul(mapped.weight.mul(mapped.water).oneMinus()),
      mapped.lamps.mul(2.8),
    );
    coast.addAssign(shoreline.mul(lamp).mul(contribution));
  }
  const ripple = vnoise2TSL(xz.mul(vec2(0.32, 0.09)));
  const light = clamp(slope.oneMinus(), float(0), float(1)).mul(0.29).add(0.018);
  const dusk = smoothstep(float(-0.11), float(0.025), sunY).oneMinus();
  return vec3(1, 0.58, 0.28)
    .mul(min(float(1), coast))
    .mul(weight)
    .mul(light)
    .mul(ripple.mul(ripple).add(0.04))
    .mul(dusk);
}
