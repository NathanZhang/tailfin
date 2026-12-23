import { classifyRings, VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { footprintExclusions } from '../landmarks/landmark-sites';
import { addRoofPlant, facadeStyle } from './roof-detail';
import { Earcut } from 'three/src/extras/Earcut.js';

export interface CityMesh {
  vertices: Float32Array;
  indices: Uint16Array;
}
export const CITY_STRIDE = 10;
const MAX_VERTICES = 22_000;
export type Point3 = readonly [x: number, y: number, z: number];

export function cityGeometry() {
  const vertices: number[] = [],
    indices: number[] = [];
  function vertex(
    point: Point3,
    normal: Point3,
    x: number,
    z: number,
    height: number,
    surface: number,
  ) {
    const i = vertices.length / CITY_STRIDE;
    vertices.push(...point, ...normal, x, z, height, surface);
    return i;
  }
  function quad(
    a: Point3,
    b: Point3,
    c: Point3,
    d: Point3,
    n: Point3,
    x: number,
    z: number,
    h: number,
    style: number,
  ) {
    const i = vertex(a, n, x, z, h, style);
    vertex(b, n, x, z, h, style);
    vertex(c, n, x, z, h, style);
    vertex(d, n, x, z, h, style);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function finish(): CityMesh {
    if (vertices.length / CITY_STRIDE > 65535)
      throw new RangeError('City mesh exceeds a single index buffer');
    return { vertices: Float32Array.from(vertices), indices: Uint16Array.from(indices) };
  }
  return { vertices, indices, vertex, quad, finish };
}
export type CityBuilder = ReturnType<typeof cityGeometry>;

interface Footprint {
  feature: VectorTileFeature;
  height: number;
  base: number;
  weight: number;
}
function readFootprints(bytes: ArrayBuffer, metres: number, key: string) {
  const omit = footprintExclusions(key, metres);
  const layer = new VectorTile(new PbfReader(new Uint8Array(bytes))).layers['building'];
  const list: Footprint[] = [];
  if (!layer) return list;
  for (let i = 0; i < layer.length; ++i) {
    const feature = layer.feature(i),
      props = feature.properties;
    if (feature.type !== 3 || props['hide_3d']) continue;
    const height = Number(props['render_height']),
      base = Math.max(0, Number(props['render_min_height'] ?? 0));
    if (!(height >= 18 && height <= 1000 && base < height)) continue;
    const [x0, z0, x1, z1] = feature.bbox() as [number, number, number, number];
    const size = feature.extent;
    if (x1 <= 0 || z1 <= 0 || x0 >= size || z0 >= size) continue;
    if (
      omit.some(
        (p) =>
          Math.hypot(
            p.x - ((x0 + x1) * 0.5 * metres) / size,
            p.z - ((z0 + z1) * 0.5 * metres) / size,
          ) < p.radius,
      )
    )
      continue;
    const radius = (Math.sqrt((x1 - x0) * (z1 - z0)) * metres) / size;
    if (radius < 6 && height < 110) continue;
    list.push({
      feature,
      height,
      base,
      weight: height * Math.min(1.3, Math.max(0.7, radius / 29)),
    });
  }
  return list.toSorted((a, b) => b.weight - a.weight);
}

export function cityBlocks(bytes: ArrayBuffer, metres: number, key: string): CityMesh {
  const mesh = cityGeometry();
  const roofs: { flat: number[]; x: number; z: number; height: number; seed: number }[] = [];
  buildings: for (const { feature, height, base } of readFootprints(bytes, metres, key)) {
    const seed = Math.imul(feature.id ?? height, 0x9e3779b1) >>> 0;
    const variation = seed / 0x100000000;
    const style = facadeStyle(feature.properties['colour'], variation);
    const scale = metres / feature.extent;
    const bottom = base > 0 ? base : -13;
    for (const polygon of classifyRings(feature.loadGeometry())) {
      const flat: number[] = [],
        holes: number[] = [];
      let x = 0,
        z = 0;
      for (const ring of polygon) {
        if (ring.length < 4) continue;
        if (flat.length > 0) holes.push(flat.length / 2);
        for (let i = 0; i < ring.length - 1; ++i) {
          const p = ring[i]!;
          flat.push(p.x * scale, p.y * scale);
          x += p.x * scale;
          z += p.y * scale;
        }
      }
      const count = flat.length / 2;
      if (count < 3 || count > 512) continue;
      if (mesh.vertices.length / CITY_STRIDE + count * 5 > MAX_VERTICES) break buildings;
      x /= count;
      z /= count;
      if (
        base === 0 &&
        height >= 46 &&
        count <= 22 &&
        holes.length === 0 &&
        roofs.length < 42 &&
        variation > 0.17
      )
        roofs.push({ flat, x, z, height, seed: variation });
      const offset = mesh.vertices.length / CITY_STRIDE;
      const roof = Earcut.triangulate(flat, holes);
      for (let i = 0; i < count; ++i)
        mesh.vertex([flat[i * 2]!, height, flat[i * 2 + 1]!], [0, 1, 0], x, z, height, style);
      for (let j = 0; j < roof.length; j += 3)
        mesh.indices.push(offset + roof[j]!, offset + roof[j + 2]!, offset + roof[j + 1]!);
      let start = 0;
      for (const end of [...holes, count]) {
        for (let i = start; i < end; ++i) {
          const j = i + 1 === end ? start : i + 1;
          const x0 = flat[i * 2]!,
            z0 = flat[i * 2 + 1]!,
            x1 = flat[j * 2]!,
            z1 = flat[j * 2 + 1]!;
          const dx = x1 - x0,
            dz = z1 - z0,
            d = Math.hypot(dx, dz);
          if (d < 0.01) continue;
          mesh.quad(
            [x0, bottom, z0],
            [x0, height, z0],
            [x1, height, z1],
            [x1, bottom, z1],
            [dz / d, 0, -dx / d],
            x,
            z,
            height,
            style,
          );
        }
        start = end;
      }
    }
  }
  for (const roof of roofs) addRoofPlant(mesh, roof.flat, roof.x, roof.z, roof.height, roof.seed);
  return mesh.finish();
}
