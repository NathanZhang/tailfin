import type { DisposableBag } from '@engine/core/disposable';
import { proceduralBumpNormal } from '@engine/three/procedural-bump';
import { createPaint } from '@engine/three/canvas-texture';
import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  cameraProjectionMatrix,
  cross,
  exp,
  float,
  frontFacing,
  Fn,
  length,
  max,
  mix,
  materialColor,
  mx_noise_float,
  fwidth,
  modelWorldMatrixInverse,
  normalLocal,
  normalize,
  positionLocal,
  positionView,
  screenSize,
  smoothstep,
  texture as sampleTexture,
  uniform,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { LIVERIES, type AircraftFinish } from '@/config/liveries.catalog';
import { emblem } from '../../markings';
import { ease } from '@engine/core/math';
import { inflation } from '@/gameplay/airdrop';

const GORES = 48;
const STEPS = 8;
const TAU = 2 * Math.PI;
const LINES = 13.7;
const SKIRT = 6.52;

const profile = [
  [1, 0],
  [1.004, 0.077],
  [1.012, 0.194],
  [1.021, 0.421],
  [1.027, 0.767],
  [1.026, 1.077],
  [1.016, 1.422],
  [0.996, 1.856],
  [0.971, 2.217],
  [0.927, 2.599],
  [0.867, 2.942],
  [0.786, 3.225],
  [0.691, 3.464],
  [0.585, 3.642],
  [0.473, 3.757],
  [0.361, 3.788],
  [0.239, 3.717],
  [0.153, 3.49],
  [0.099, 3.254],
  [0.085, 3.137],
] as const;
type Pose = 'closed' | 'whipping' | 'reefed' | 'full' | 'ruffled' | 'spent';
type Point = [number, number, number];

function opening(pose: 'closed' | 'whipping' | 'reefed', a: number, t: number): Point {
  const caught = pose === 'reefed';
  const phase = pose === 'whipping' ? 2.72 : 0;
  const bow = Math.sin(Math.PI * t);
  const wave = Math.sin(6.7 * t - phase);
  const width = caught
    ? 1.943 + 0.69 * Math.sin(4.54 * t) - 0.98 * t
    : 0.364 + 0.153 * bow - 0.205 * t;
  const twist = a + (caught ? 0.08 : 0.315) * (wave + 2 * t);
  const kinks = Math.cos(a * 5 + 9 * t - phase) * 0.53 + 0.47 * Math.sin(3 * a - t * 8);
  const pleats =
    Math.sin(a * 17 + t * 4.9 + 1.46 * kinks) * 0.51 +
    Math.cos(a * 11 - t * 12.67) * 0.32 +
    Math.cos(a * 31 + t * 8.94) * 0.17;
  const pinch = Math.cos(a * 2 + 1.39 * wave + t * 1.7);
  const radius = width * (1 + 0.139 * kinks + 0.184 * pinch + (caught ? 0.096 : 0.317) * pleats);
  const x = (caught ? 0.23 : 0.386) * wave * bow + 0.18 * t;
  const z = Math.cos(9 * t - phase) * bow * 0.331 + (caught ? 0.19 : -0.257) * t;
  const y =
    Math.sqrt(LINES * LINES - radius * radius) +
    (caught ? 6.411 : 7.907) * t +
    (0.057 + 0.264 * bow) * kinks +
    (0.039 + 0.119 * bow) * pleats;
  return [x + Math.cos(twist) * radius, y, z + Math.sin(twist) * radius];
}

function surfacePoint(pose: Pose, i: number, j: number): Point {
  const turn = i / STEPS;
  const a = (turn * TAU) / GORES;
  const t = j / (profile.length - 1);
  if (pose === 'closed' || pose === 'whipping' || pose === 'reefed') return opening(pose, a, t);
  const [fraction, up] = profile[j]!;
  const gore = Math.abs(Math.sin(turn * Math.PI));
  const folds = 0.65 * Math.sin(a * 11 + t * 12) + 0.35 * Math.sin(a * 17 - 7 * t);
  const sway = 0.061 * Math.cos(3 * a + 2 * t) + 0.027 * Math.sin(10 * a + t);
  const ruffle = pose === 'ruffled' ? 1 : 0;
  const hem = Math.pow(1 - t, 4);
  const billow = Math.pow(gore, 0.79) * (0.115 + 0.064 * hem);
  const fill = pose === 'spent' ? 0.779 : 1;
  const skirt = SKIRT * fill;
  const bottom = Math.sqrt(LINES * LINES - skirt * skirt);
  let r =
    skirt * fraction +
    billow * (1 - Math.pow(t, 4)) * (1 - 0.8 * fill * t) +
    sway * fill +
    hem * folds * (0.037 + ruffle * 0.115) +
    0.031 * fill * Math.sin(27 * a + t * 2.61) * Math.cos(t * 19 - 5 * a);
  let y =
    bottom +
    up +
    billow * t * 0.619 +
    gore * hem * 0.119 +
    fill * (0.109 * Math.sin(a * 2 + t) + 0.079 * folds) +
    ruffle * (0.17 * Math.cos(a * 3 + 5 * t) + hem * 0.098 * Math.sin(7 * a));
  let z = 0;
  if (pose === 'spent') {
    r *= 0.743 + 0.194 * folds;
    y = 0.141 + 0.718 * t + gore * 0.21 + 0.341 * folds;
    z = 5.39 + 1.52 * t;
  }
  return [Math.cos(a) * r, y, z + Math.sin(a) * r];
}

function panels(pose: Pose, stride: 1 | 4) {
  const geometry = new THREE.BufferGeometry();
  const vertices: number[] = [];
  const indices: number[] = [];
  const texture: number[] = [];
  const dyes: number[] = [];
  const cols = (GORES * STEPS) / stride;
  const rows = Math.ceil((profile.length - 1) / stride);
  for (let row = 0; row <= rows; row++) {
    const j = Math.round((row * (profile.length - 1)) / rows);
    for (let col = 0; col <= cols; col++) {
      const i = col * stride;
      vertices.push(...surfacePoint(pose, i, j));
      if (pose === 'full') {
        const seam = i % STEPS === 0;
        const gore = Math.floor(i / STEPS) % GORES;
        const tone =
          (seam ? 1 - 0.311 / stride : 1) *
          (0.923 + 0.086 * Math.cos(1.271 * gore) + 0.032 * Math.sin(j + gore * 6)) *
          (0.832 + 0.168 * Math.min(1, j / 7));
        dyes.push(tone, tone, tone * (1 + 0.047 * Math.sin(gore)));
        texture.push(i / STEPS, j / (profile.length - 1));
      }
      if (col < cols && row < rows) {
        const b = row * (cols + 1) + col,
          n = b + cols + 1;
        indices.push(b, n, b + 1, b + 1, n, n + 1);
      }
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  if (texture.length) {
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(texture, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(dyes, 3));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function ribbons(count: number, segment: (index: number) => [Point, Point]) {
  const geometry = new THREE.BufferGeometry();
  const vertices: number[] = [],
    indices: number[] = [],
    texture: number[] = [],
    tangents: number[] = [];
  for (let i = 0; i < count; i++) {
    const [start, tip] = segment(i);
    for (const point of [start, tip]) {
      for (const side of [-1, 1]) {
        vertices.push(...point);
        tangents.push(tip[0] - start[0], tip[1] - start[1], tip[2] - start[2]);
        texture.push(side, point === tip ? 1 : 0);
      }
    }
    const at = i * 4;
    indices.push(at, at + 1, at + 3, at, at + 3, at + 2);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(texture, 2));
  return geometry;
}

function suspension(pose: Pose) {
  return ribbons(GORES, (i) => {
    const a = (i * TAU) / GORES;
    return [[0.023 * Math.cos(a), 0, 0.023 * Math.sin(a)], surfacePoint(pose, i * STEPS, 0)];
  });
}

function rigged(bag: DisposableBag, shape: (pose: Pose) => THREE.BufferGeometry) {
  const geo = bag.track(shape('full'));
  const poses = (['closed', 'whipping', 'reefed', 'ruffled', 'spent'] as const).map(shape);
  for (const attr of ['position', 'normal'] as const) {
    geo.morphAttributes[attr] = poses.map((p) => p.getAttribute(attr) as THREE.BufferAttribute);
  }
  geo.computeBoundingSphere();
  return geo;
}

function bridle(bag: DisposableBag) {
  const geo = bag.track(
    ribbons(4, (i) => [
      [i % 2 ? 0.693 : -0.693, 1.913, i < 2 ? 0.727 : -0.727],
      [0, 0, 0],
    ]),
  );
  const targets: Point[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const deltas = targets.map((delta) => ribbons(4, () => [[0, 0, 0], delta]));
  geo.morphTargetsRelative = true;
  for (const attr of ['position', 'normal'] as const) {
    geo.morphAttributes[attr] = deltas.map((d) => d.getAttribute(attr) as THREE.BufferAttribute);
  }
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 4.1);
  return geo;
}

function clothTexture(bag: DisposableBag) {
  const { texture, ctx } = createPaint(160, 768, bag);
  texture.wrapS = THREE.RepeatWrapping;
  const grad = ctx.createLinearGradient(0, 0, 160, 0);
  for (const [stop, tone] of [
    [0, '#b7b9ab'],
    [0.032, '#e2e2d6'],
    [0.26, '#fffefa'],
    [0.81, '#fffefa'],
    [1, '#bec0b7'],
  ] as const)
    grad.addColorStop(stop, tone);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 160, 768);
  for (let k = 0; k < 884; k++) {
    ctx.strokeStyle = k % 3 ? '#4a473e15' : '#fffffa39';
    ctx.lineWidth = (k % 4) + 0.5;
    const x = 80 + 79 * Math.sin(k * 4.3),
      h = (k * 151) % 768;
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.quadraticCurveTo(x + 13 * Math.sin(k), h + 9, x + 8 * Math.cos(2 * k), h + 43);
    ctx.stroke();
  }
  ctx.fillStyle = '#423f335e';
  for (const h of [0, 5, 153, 311, 431, 573, 687, 754])
    ctx.fillRect(0, h, 160, h === 0 || h === 754 ? 14 : 1.7);
  ctx.fillStyle = '#fffdec89';
  for (const x of [1, 157]) ctx.fillRect(x, 0, 2, 768);
  return texture;
}

function cordMaterial(bag: DisposableBag, radius: number, extinction: THREE.Node<'float'>) {
  const material = bag.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      color: 0xb0aa94,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const coverage = varyingProperty('float', 'vSuspensionCoverage');
  material.positionNode = Fn(() => {
    const toEye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal);
    const side = normalize(cross(normalLocal, toEye).add(vec3(0.0001, 0.0003, 0.0002)));
    const width = max(
      float(radius * 1.12),
      length(toEye)
        .mul(1.95)
        .div(screenSize.y.mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)),
    );
    coverage.assign(float(radius).div(width));
    return positionLocal.add(side.mul(uv().x).mul(width));
  })();
  material.opacityNode = coverage
    .mul(smoothstep(float(0.084), float(0.992), abs(uv().x)).oneMinus())
    .mul(exp(length(positionView).mul(extinction)));
  return material;
}

function ripstop(bag: DisposableBag, weave: THREE.Texture, print: THREE.Texture, color: number) {
  const material = bag.track(
    new THREE.MeshSSSNodeMaterial({
      color,
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.83,
      envMapIntensity: 0.47,
      sheen: 0.22,
      sheenRoughness: 0.76,
      sheenColor: 0xc6bb8c,
    }),
  );
  const coord = uv();
  const u = coord.x
    .negate()
    .add(GORES * 0.375)
    .div(GORES / 2)
    .fract()
    .sub(0.5)
    .mul(4)
    .add(0.5);
  const stamp = sampleTexture(print, vec2(u, coord.y.mul(-2).add(1.18)));
  const ink = stamp.a.mul(frontFacing.select(0.94, 0.16));
  const dyed = mix(materialColor.rgb, stamp.rgb, ink).mul(sampleTexture(weave).rgb);
  material.colorNode = vec4(dyed, 1);
  material.thicknessColorNode = dyed;
  material.thicknessDistortionNode = float(0.26);
  material.thicknessPowerNode = float(2.4);
  material.thicknessScaleNode = float(0.82);
  material.thicknessAttenuationNode = float(0.126);
  const folds = vec3(
    coord.x.mul(9),
    coord.y.mul(16),
    mx_noise_float(positionLocal.mul(0.48)).mul(2.8),
  );
  const grain = mx_noise_float(folds).mul(
    smoothstep(0.037, 0.144, length(fwidth(positionLocal))).oneMinus(),
  );
  material.normalNode = proceduralBumpNormal(grain, 0.0036);
  material.roughnessNode = grain.mul(0.14).add(0.816);
  return material;
}

export function parachutes(bag: DisposableBag) {
  const fabric = rigged(bag, (pose) => panels(pose, 1));
  const distant = rigged(bag, (pose) => panels(pose, 4));
  const cords = rigged(bag, suspension);
  const weave = clothTexture(bag);
  const print = createPaint(512, 320, bag);
  function paint(finish: AircraftFinish) {
    const { trim, foil } = LIVERIES[finish.livery];
    print.ctx.clearRect(0, 0, 512, 320);
    emblem(
      print.ctx,
      finish.airline,
      256,
      163,
      362,
      211,
      finish.livery === 'ash' ? '#202932' : foil,
      trim,
    );
    print.texture.needsUpdate = true;
  }
  const cloth = [0x79805e, 0x737c59, 0x9a9e7d, 0x798466].map((color) =>
    ripstop(bag, weave, print.texture, color),
  );
  const extinction = uniform(0);
  const twine = cordMaterial(bag, 0.036, extinction);
  const rope = cordMaterial(bag, 0.008, extinction);
  const strap = bridle(bag);
  const daylight = new THREE.Color(0xb0aa94);
  const night = new THREE.Color(0x272838);
  function illuminate(sunElevation: number, density: number) {
    extinction.value = -0.024 * ease(0.08, 0.76, density);
    rope.color.lerpColors(night, daylight, ease(-6, 13, sunElevation));
    twine.color.copy(rope.color).multiplyScalar(1.23);
  }
  function create(index: number) {
    const root = new THREE.Group();
    const dome = new THREE.Mesh(fabric, cloth[index % cloth.length]);
    dome.castShadow = true;
    dome.receiveShadow = true;
    const lines = new THREE.Mesh(cords, rope);
    root.name = 'Parachute';
    root.add(dome, lines);
    const webbing = new THREE.Mesh(strap, twine);
    const scale = 0.962 + 0.036 * Math.sin(index * 31.7);
    function update(age: number, landed: number | null, anchor: THREE.Vector3) {
      const f = inflation(age, index);
      const closed = 1 - ease(0.022, 0.296, f);
      const reefed = 1 - closed - ease(0.296, 1, f);
      const whip = 0.5 + 0.5 * Math.sin(age * 19.7 + index * 4.3);
      const spent = landed === null ? 0 : ease(0.08, 2.94, age - landed);
      const ruffle = ease(0.921, 1, f) * (0.5 + 0.5 * Math.sin(4.5 * age + index));
      for (const m of [dome, lines]) {
        const weights = m.morphTargetInfluences!;
        weights[0] = closed * (1 - whip) * (1 - spent);
        weights[1] = closed * whip * (1 - spent);
        weights[2] = reefed * (1 - spent);
        weights[3] = ruffle * (1 - spent);
        weights[4] = spent;
      }
      const reach = ease(0.047, 0.693, age);
      root.scale.setScalar(scale * reach);
      root.scale.x *= 1 + Math.max(0, f - 1) * 0.824;
      root.scale.z = root.scale.x;
      root.scale.y *= 1 + 0.021 * Math.sin(age * 3 + index) * f;
      root.visible = reach > 0;
      webbing.visible = root.visible;
      anchor.toArray(webbing.morphTargetInfluences);
    }
    function detail(distance: number, projectedHeight: number) {
      dome.geometry = projectedHeight < 0.003 ? distant : fabric;
      lines.visible = distance < 820;
    }
    return { root, webbing, update, detail };
  }
  return { create, illuminate, paint };
}
