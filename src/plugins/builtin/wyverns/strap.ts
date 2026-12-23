import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Mesh,
  MeshStandardNodeMaterial,
  type Object3D,
  Vector3,
} from 'three/webgpu';
import { cos, fwidth, mix, sin, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { paintedColor } from '@/plugins/sdk/surface';

const profile = [
  [0.014, 0, 0x482419],
  [0.013, 0.0035, 0x78452f],
  [0.01, 0.0048, 0x835039],
  [0.008, 0.004, 0x4d281c],
  [0, 0.0048, 0x754328],
  [-0.008, 0.004, 0x4d281c],
  [-0.01, 0.0048, 0x835039],
  [-0.013, 0.0035, 0x78452f],
  [-0.014, 0, 0x482419],
  [-0.012, -0.0037, 0x74492e],
  [0, -0.0045, 0x63351d],
  [0.012, -0.0037, 0x74492e],
] as const;

const repeat = 0.112;

function leather(tack: Object3D | undefined) {
  if (!(tack instanceof Mesh) || !(tack.material instanceof MeshStandardNodeMaterial))
    throw new Error('Missing bridle leather');
  const hide = tack.material;
  const material = new MeshStandardNodeMaterial({
    name: 'Rein leather',
    normalMap: hide.normalMap,
    normalScale: hide.normalScale,
    roughnessMap: hide.roughnessMap,
    roughness: hide.roughness,
  });
  const dye = hide.map ? texture(hide.map).rgb : vec3(1);
  const along = uv().y.mul(20);
  const phase = along.mul(Math.PI * 2);
  const off = uv().x.abs().mul(112).sub(10.13).add(sin(phase).mul(0.19)).abs();
  const thread = smoothstep(0.26, 0.63, off)
    .oneMinus()
    .mul(smoothstep(-0.72, -0.21, cos(phase)));
  const visible = smoothstep(0.18, 0.62, fwidth(along)).oneMinus();
  material.colorNode = dye.mul(mix(paintedColor.rgb, vec3(0.58, 0.32, 0.135), thread.mul(visible)));
  material.emissiveNode = hide.emissiveNode;
  return material;
}

export function leatherStrap(rows: number, tack: Object3D | undefined) {
  const geometry = new BufferGeometry();
  const width = profile.length;
  const count = rows * width;
  const position = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  const tint = new BufferAttribute(new Float32Array(count * 3), 3);
  const normal = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  const path = Array.from({ length: rows }, () => new Vector3());
  const rails = path.map(() => new Vector3());
  const coords = new BufferAttribute(new Float32Array(count * 2), 2);
  const index: number[] = [];
  const section = profile.map(([x, y, color], i) => {
    const a = profile[(i + width - 1) % width]!,
      b = profile[(i + 1) % width]!;
    const nx = b[1] - a[1],
      ny = a[0] - b[0];
    const length = Math.hypot(nx, ny);
    return { x, y, nx: nx / length, ny: ny / length, hue: new Color(color) };
  });
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      const { r, g, b } = section[i]!.hue;
      tint.setXYZ(k, r, g, b);
      if (j === rows - 1) continue;
      const next = j * width + ((i + 1) % width);
      index.push(k, next, k + width, next, next + width, k + width);
    }
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', tint);
  geometry.setAttribute('uv', coords);
  const mesh = new Mesh(geometry, leather(tack));
  mesh.name = 'Reins';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const axis = new Vector3(),
    wide = new Vector3(),
    depth = new Vector3();
  const point = new Vector3();
  let bound = false;
  function update() {
    let distance = 0;
    for (let j = 0; j < rows; j++) {
      axis.subVectors(path[Math.min(j + 1, rows - 1)]!, path[Math.max(j - 1, 0)]!).normalize();
      if (!bound && j) distance += path[j]!.distanceTo(path[j - 1]!);
      wide.copy(rails[j]!);
      wide.addScaledVector(axis, -wide.dot(axis));
      if (wide.lengthSq() < 1e-7) {
        wide.set(Math.abs(axis.x) < 0.7 ? 1 : 0, Math.abs(axis.x) < 0.7 ? 0 : 1, 0);
        wide.addScaledVector(axis, -wide.dot(axis));
      }
      wide.normalize();
      depth.crossVectors(axis, wide);
      for (let i = 0; i < width; i++) {
        const { x, y, nx, ny } = section[i]!;
        const k = j * width + i;
        if (!bound) coords.setXY(k, x / repeat, distance / repeat);
        point.copy(path[j]!).addScaledVector(wide, x).addScaledVector(depth, y);
        position.setXYZ(k, point.x, point.y, point.z);
        point.copy(wide).multiplyScalar(nx).addScaledVector(depth, ny);
        normal.setXYZ(k, point.x, point.y, point.z);
      }
    }
    bound = true;
    position.needsUpdate = normal.needsUpdate = true;
  }
  return { mesh, path, rails, update };
}
