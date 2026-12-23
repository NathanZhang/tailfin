import { createGlobalGeoTransform } from '../geo-math';

export const SITES = {
  taipei: [25.033668, 121.56481, 41],
  petronas: [3.157919, 101.711791, 67],
  finance: [31.236578, 121.503041, 46],
  jinMao: [31.237252, 121.501397, 43],
  ifc: [22.285299, 114.159276, 41],
  taj: [27.175035, 78.042079, 72],
  marina: [1.283724, 103.86054, 81],
  flyer: [1.289409, 103.863126, 78],
  towerBridge: [51.505515, -0.075367, 57],
  brooklyn: [40.705685, -73.996345, 42],
  needle: [47.620504, -122.349308, 33],
  skytree: [35.710045, 139.810719, 39],
  cnTower: [43.642589, -79.387086, 35],
  willis: [41.878886, -87.635898, 54],
  empire: [40.748421, -73.985671, 49],
  burj: [25.19719, 55.27437, 74],
  gate: [37.820107, -122.47861, 0],
  eiffel: [48.85826, 2.2945, 83],
  oneWorld: [40.713, -74.01319, 44],
  opera: [-33.857119, 151.215158, 65],
  harbour: [-33.85228, 151.21067, 316],
  khufu: [29.97917, 31.13421, 114],
  khafre: [29.97599, 31.13073, 107],
  menkaure: [29.9725, 31.12825, 53],
  giA: [29.97887, 31.13621, 36],
  giB: [29.97834, 31.13621, 35],
  giC: [29.97786, 31.13621, 34],
  giiiA: [29.97163, 31.12829, 32],
  giiiB: [29.97163, 31.12782, 32],
  giiiC: [29.97163, 31.1274, 32],
  pearl: [31.241893, 121.49526, 58],
  shanghai: [31.23562, 121.50127, 58],
} as const;
export type Site = keyof typeof SITES;

export function sitesNear(lat: number, lon: number, range = 42_000) {
  const origin = createGlobalGeoTransform(lat, lon);
  const result: { id: Site; x: number; z: number; radius: number }[] = [];
  for (const id of Object.keys(SITES) as Site[]) {
    const [a, b, radius] = SITES[id];
    if (Math.abs(a - lat) > 0.5) continue;
    const p = createGlobalGeoTransform(a, b);
    const x = (p.normX0 - origin.normX0) / origin.normPerMeter;
    const z = (p.normY0 - origin.normY0) / origin.normPerMeter;
    if (Math.hypot(x, z) < range) result.push({ id, x, z, radius });
  }
  return result;
}

export const BRIDGES = {
  brooklyn: { angle: -0.766, span: 1021, width: 49 },
  towerBridge: { angle: 0.394, span: 278, width: 29 },
  gate: { angle: -0.0922, span: 2737, width: 55 },
  harbour: { angle: 0.482, span: 835, width: 106 },
} as const;

export const HALF_SUSPENSION = 983;
export function gateSection(station: number, offset = 0, dy = 0): [number, number, number] {
  const south = station > 0;
  const sign = south ? 1 : -1;
  const d = Math.abs(station);
  const straight = south ? 1160 : 1180;
  const radius = south ? 332 : 306;
  const bend = Math.max(0, d - straight) / radius;
  const c = Math.cos(bend),
    s = Math.sin(bend);
  const t = Math.min(1, d / HALF_SUSPENSION);
  const approach = Math.max(0, d - HALF_SUSPENSION) / (BRIDGES.gate.span * 0.5 - HALF_SUSPENSION);
  const y = 77 - (south ? 10.2 : 5.9) * t * t + (south ? -13.2 : 2.55) * approach;
  return [
    sign * radius * (1 - c) + offset * c,
    y + dy,
    sign * (Math.min(d, straight) + radius * s) - offset * s,
  ];
}

export function isBridge(key: Site): key is keyof typeof BRIDGES {
  return Object.hasOwn(BRIDGES, key);
}

export function tileSites(key: string, meters: number) {
  const [zoom, x, y] = key.split('/').map(Number) as [number, number, number];
  const n = 2 ** zoom;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const lon = (x / n) * 360 - 180;
  return sitesNear(lat, lon, meters * 1.7);
}

export function footprintExclusions(key: string, meters: number) {
  return tileSites(key, meters).filter((site) => site.radius > 0);
}
