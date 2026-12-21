import * as THREE from 'three/webgpu';

// Bounds in the GLB's local metres, between the lift fan, gun pod and main wells.
export const INNER = 0.565;
export const OUTER = 1.465;
export const SEAM = (INNER + OUTER) / 2;
export const FORE = -2.14;
export const AFT = 1.94;

// The belly is a single indexed skin. Split only triangles that meet the two
// openings, interpolating the original UVs and normals at every cut. A closed
// panel then reconstructs the original surface, including the painted markings.
export function cutBayDoors(mesh: THREE.Mesh) {
  const geometry = mesh.geometry;
  const index = geometry.getIndex()!;
  const attributes = ['position', 'normal', 'uv'].map((name) => {
    const source = geometry.getAttribute(name);
    return { name, width: source.itemSize, values: Array.from(source.array) };
  });
  const xyz = attributes[0]!.values;
  const fixed: number[] = [];
  const panels = [[], [], [], []] as number[][];

  function split(poly: number[], axis: number, plane: number) {
    const low: number[] = [];
    const high: number[] = [];
    let a = poly[poly.length - 1]!;
    for (const b of poly) {
      const u = xyz[a * 3 + axis]! - plane;
      const v = xyz[b * 3 + axis]! - plane;
      if (u * v < 0) {
        const t = u / (u - v);
        const vertex = xyz.length / 3;
        for (const { width, values } of attributes) {
          for (let k = 0; k < width; k++) {
            const start = values[a * width + k]!;
            values.push(start + (values[b * width + k]! - start) * t);
          }
        }
        xyz[vertex * 3 + axis] = plane;
        low.push(vertex);
        high.push(vertex);
      }
      if (v <= 0) low.push(b);
      if (v >= 0) high.push(b);
      a = b;
    }
    return [low, high] as const;
  }

  function fill(dest: number[], polygon: number[]) {
    for (let j = 2; j < polygon.length; j++) dest.push(polygon[0]!, polygon[j - 1]!, polygon[j]!);
  }

  for (let i = 0; i < index.count; i += 3) {
    let poly = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const side = xyz[poly[0]! * 3]! < 0 ? -1 : 1;
    if (
      poly.every((v) => xyz[3 * v + 1]! > -0.68) ||
      poly.every((v) => xyz[3 * v + 2]! < FORE) ||
      poly.every((v) => xyz[3 * v + 2]! > AFT) ||
      poly.every((v) => side * xyz[3 * v]! < INNER) ||
      poly.every((v) => side * xyz[3 * v]! > OUTER)
    ) {
      fixed.push(...poly);
      continue;
    }
    for (const [axis, plane, keep] of [
      [1, -0.68, 0],
      [2, FORE, 1],
      [2, AFT, 0],
      [0, side * INNER, side > 0 ? 1 : 0],
      [0, side * OUTER, side > 0 ? 0 : 1],
    ] as const) {
      const pieces = split(poly, axis, plane);
      fill(fixed, pieces[keep === 1 ? 0 : 1]);
      poly = pieces[keep];
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    // The source includes a second inward-facing shell. Its cutout is
    // replaced by the well and liner, only the exterior belongs to the door.
    if (poly.every((v) => attributes[1]!.values[3 * v + 1]! > -0.2)) continue;
    const halves = split(poly, 0, side * SEAM);
    const offset = side < 0 ? 0 : 2;
    fill(panels[offset]!, halves[side < 0 ? 1 : 0]);
    fill(panels[offset + 1]!, halves[side < 0 ? 0 : 1]);
  }
  for (const { name, width, values } of attributes) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, width));
  }
  const doors = panels.map((indices) => geometry.setIndex(indices).toNonIndexed());
  geometry.setIndex(fixed);
  return doors;
}
