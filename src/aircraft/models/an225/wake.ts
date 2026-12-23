import { ease, clamp } from '@engine/core/math';
import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { POWER_UP, TRAIL_END } from '@/gameplay/launch';
import type { AscentTrack } from './trajectory';

const START = POWER_UP + 0.24;
const COUNT = 1032;
const SCALE = 128;
function hash(a: number) {
  const x = Math.sin(a * 17.143 + 12.371) * 42165.89;
  return x - Math.floor(x);
}
function noise(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i,
    v = y - j;
  const a = i + 311 * j;
  const t = u * u * (3 - 2 * u);
  const b = hash(a) * (1 - t) + hash(a + 1) * t;
  return b + (hash(a + 311) * (1 - t) + hash(a + 312) * t - b) * v * v * (3 - 2 * v);
}

function vapour(bag: DisposableBag) {
  const data = new Uint8Array(SCALE * SCALE * 4 * 4);
  for (let k = 0; k < 4; k++) {
    for (let y = 0; y < SCALE; y++)
      for (let x = 0; x < SCALE; x++) {
        const u = (2 * (x + 0.5)) / SCALE - 1,
          v = (2 * (y + 0.5)) / SCALE - 1;
        const radius = Math.hypot(u, v);
        let n = 0;
        for (let j = 0; j < 5; j++) {
          const f = 2.6 * 2 ** j;
          n += (noise(u * f + k * 19, v * f + k * 8) - 0.5) * 0.56 ** j;
        }
        const d = radius + n * 0.358;
        const coverage = (1 - ease(0.026, 0.963, d)) * (1 - ease(0.829, 1, radius));
        const light = clamp(0.883 + n * 0.267 + v * 0.124, 0.45, 1);
        const i = 4 * (y * 4 * SCALE + k * SCALE + x);
        data[i] = data[i + 1] = data[i + 2] = Math.round(light * 255);
        data[i + 3] = Math.round(coverage * 255);
      }
  }
  const tex = bag.track(new THREE.DataTexture(data, SCALE * 4, SCALE));
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createWake(world: THREE.Group, track: AscentTrack, bag: DisposableBag) {
  const geometry = bag.track(new THREE.BufferGeometry());
  const positions = new THREE.BufferAttribute(new Float32Array(COUNT * 12), 3).setUsage(
    THREE.DynamicDrawUsage,
  );
  const colors = new THREE.BufferAttribute(new Float32Array(COUNT * 16), 4).setUsage(
    THREE.DynamicDrawUsage,
  );
  const uv = new THREE.BufferAttribute(new Float32Array(COUNT * 8), 2);
  const indices: number[] = [];
  const cells = Array.from({ length: COUNT }, (_, i) => {
    const n = i * 4;
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    const u = Math.floor(4 * hash(i)) / 4;
    uv.setXY(n, u, 0);
    uv.setXY(n + 1, u + 0.25, 0);
    uv.setXY(n + 2, u + 0.25, 1);
    uv.setXY(n + 3, u, 1);
    return {
      source: new THREE.Vector3(),
      direction: new THREE.Vector3(),
      birth: START + i * 0.00894 + i * i * 0.0000085,
      angle: hash(i + 14) * Math.PI * 2,
      spin: hash(i + 162) - 0.5,
      x: hash(i + 288) - 0.5,
      y: hash(i + 511) - 0.5,
      size: 0.77 + hash(i + 1) * 0.56,
    };
  });
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('color', colors);
  geometry.setIndex(indices);
  const material = bag.track(
    new THREE.MeshBasicMaterial({
      map: vapour(bag),
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const trail = new THREE.Mesh(geometry, material);
  trail.name = 'Condensation';
  trail.frustumCulled = false;
  trail.renderOrder = 4;
  world.add(trail);
  const center = new THREE.Vector3();
  const rotor = new THREE.Quaternion();
  const offset = new THREE.Vector3();
  let emitted = 0;
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const axis = new THREE.Vector3();
  function hide() {
    emitted = 0;
    trail.visible = false;
  }
  return {
    hide,
    prepare() {
      trail.visible = true;
      geometry.setDrawRange(0, 6);
    },
    update(
      t: number,
      camera: THREE.Camera,
      sun: number,
      wind: { x: number; z: number },
      cloud: number,
    ) {
      if (t <= START || t >= TRAIL_END) {
        hide();
        return;
      }
      const daylight = ease(-8, 16, sun);
      const dusk = ease(-9, 3, sun) * (1 - ease(3, 29, sun));
      const scatter = (1 - ease(TRAIL_END - 5, TRAIL_END, t)) * (1 - 0.51 * clamp(cloud, 0, 1));
      while (emitted < COUNT && cells[emitted]!.birth <= t) {
        const cell = cells[emitted++]!;
        track.sample(cell.birth, cell.source, rotor);
        cell.source.sub(track.origin).add(offset.set(0, 2.54, 15.46).applyQuaternion(rotor));
        cell.direction.set(0, 0, 1).applyQuaternion(rotor);
      }
      let first = -1,
        last = 0;
      for (let i = 0; i < emitted; i++) {
        const cell = cells[i]!;
        const age = t - cell.birth;
        if (age > 12.4) continue;
        if (first === -1) first = i;
        last = i;
        const exhaust = 1 - Math.exp(-age * 3.83);
        const near = 1 - ease(0, 0.162, age);
        const size =
          (2.604 + 5.974 * exhaust + age * 3.26 + 0.49 * (cell.birth - START)) * cell.size;
        center
          .copy(cell.source)
          .add(track.origin)
          .addScaledVector(cell.direction, 10.98 * exhaust);
        center.x += wind.x * age + cell.x * size * 0.585;
        center.z += wind.z * age;
        center.y += cell.y * size * 0.56 + 0.72 * age;
        const angle = cell.angle + age * 0.266 * cell.spin;
        right
          .set(Math.cos(angle), Math.sin(angle), 0)
          .applyQuaternion(camera.quaternion)
          .multiplyScalar(size);
        up.set(-Math.sin(angle), Math.cos(angle), 0)
          .applyQuaternion(camera.quaternion)
          .multiplyScalar(size);
        const opacity =
          scatter *
          ease(0.055, 0.218, age) *
          (1 - ease(2.76, 12.4, age)) *
          ease(0, 0.46, cell.birth - START) *
          (1 - ease(TRAIL_END - 7, TRAIL_END - 3, cell.birth)) *
          (0.173 + 0.342 * Math.exp(-age * 0.61));
        const warmth = near * 0.742 + Math.exp(-age * 3.3) * 0.193;
        const ambient = 0.066 + daylight * 0.921;
        const red = ambient + warmth + 0.35 * dusk;
        const green = ambient + warmth * 0.52 + 0.15 * dusk + 0.02;
        const blue = ambient + warmth * 0.13 + 0.068;
        for (let j = 0; j < 4; j++) {
          axis
            .copy(center)
            .addScaledVector(right, j === 0 || j === 3 ? -1 : 1)
            .addScaledVector(up, j < 2 ? -1 : 1);
          positions.setXYZ(i * 4 + j, axis.x, axis.y, axis.z);
          colors.setXYZW(i * 4 + j, red, green, blue, opacity);
        }
      }
      trail.visible = first >= 0;
      if (first < 0) return;
      geometry.setDrawRange(first * 6, (last - first + 1) * 6);
      positions.needsUpdate = colors.needsUpdate = true;
    },
  };
}
