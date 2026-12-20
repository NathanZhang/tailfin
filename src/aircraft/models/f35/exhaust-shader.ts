import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  cameraNear,
  cameraPosition,
  ceil,
  cos,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  normalize,
  positionLocal,
  positionView,
  positionWorld,
  screenSize,
  screenUV,
  sin,
  smoothstep,
  sqrt,
  texture3DLevel,
  vec3,
  vec4,
  viewportTexture,
} from 'three/tsl';
import type { DisposableBag } from '@engine/core/disposable';

// All distances are in exit radii. +Z is downstream. The uniform holds
// spool power, reheat fraction, initial shock spacing and simulation time.
type Engine = THREE.Node<'vec4'>;
type Point = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;
const RADIUS = 1.85;
const REACH = 30;

function emissiveMaterial() {
  return new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    // Preserve the airframe AA mask in the cloud composite's alpha.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

export function createThroat(engine: Engine, transmission: (to: Point) => Scalar = () => float(1)) {
  const material = emissiveMaterial();
  material.fragmentNode = Fn(() => {
    const r = length(positionLocal.xy).toConst();
    const angle = atan(positionLocal.y, positionLocal.x);
    const rings = cos(r.mul(37).add(0.5)).mul(0.15);
    const struts = smoothstep(0.56, 0.98, cos(angle.mul(18))).mul(0.25);
    const glow = smoothstep(0.01, 0.5, r)
      .mul(0.44)
      .add(0.56)
      .mul(smoothstep(0.83, 1.14, r).oneMinus())
      .mul(rings.add(1).sub(struts));
    const dry = vec3(1, 0.106, 0.016).mul(engine.x.mul(engine.x).mul(0.36));
    const lit = vec3(8.4, 2.2, 0.44).mul(engine.y);
    return vec4(dry.add(lit).mul(glow).mul(transmission(positionWorld)), 0);
  })();
  const throat = new THREE.Mesh(new THREE.CircleGeometry(1.15, 64), material);
  throat.name = 'F135_Throat';
  throat.position.z = -1.02;
  return throat;
}

// A small periodic lattice, filtered in hardware. Independent channels
// displace the shear layer, break up its radiance and refract the background.
function noiseVolume() {
  const n = 32;
  const data = new Uint8Array(n * n * n * 4);
  let seed = 135;
  for (let i = 0; i < data.length; ++i) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const noise = new THREE.Data3DTexture(data, n, n, n);
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  return noise;
}

// March from the back face towards the eye so near-plane clipping cannot
// open a hole in the plume at maximum zoom. Clip the ray to the opposite
// wall and the end cap so the optical path stays finite looking up the pipe.
function pathLength(p: Point, ray: Point) {
  const a = max(dot(ray.xy, ray.xy), 0.00001);
  const b = dot(p.xy, ray.xy);
  const c = max(float(RADIUS * RADIUS).sub(dot(p.xy, p.xy)), 0);
  const wall = sqrt(b.mul(b).add(a.mul(c)))
    .sub(b)
    .div(a);
  const cap = ray.z
    .greaterThan(0)
    .select(float(REACH).sub(p.z), p.z)
    .div(max(abs(ray.z), 0.00001));
  return max(0, min(wall, cap)).toConst();
}

function emissionAt(p: Point, turbulent: THREE.Node<'vec4'>, spacing: Scalar, reach: Scalar) {
  const z = p.z;
  const t = z.div(reach).toConst();
  const spread = smoothstep(0, 0.93, t);
  const r = length(p.xy.add(turbulent.xy.mul(spread.mul(0.42).add(0.035)))).toConst();
  // Reflected oblique shocks converge on a small Mach disk. The
  // cells shorten and lose coherence as ambient air is entrained.
  const cells = z
    .div(spacing)
    .mul(z.mul(0.011).add(1))
    .add(turbulent.w.mul(0.09).mul(spread))
    .toConst();
  const phase = abs(fract(cells.sub(0.24)).sub(0.5)).toConst();
  const coherence = exp(cells.mul(-0.28));
  // A warm core at the lip gives way to a cooler, translucent
  // mixing layer. Its two bright edges persist beyond the core.
  const boundary = sin(cells.mul(Math.PI * 2))
    .mul(coherence)
    .mul(0.09)
    .add(1)
    .add(smoothstep(0, 2, z).mul(0.12));
  const radius = r.div(boundary).sub(turbulent.z.mul(0.105)).toConst();
  const shear = smoothstep(0.68, 1.09, radius).oneMinus();
  const rim = smoothstep(0.45, 0.85, radius);
  const cone = phase.mul(1.87).add(0.085);
  const shock = smoothstep(0, 0.2, abs(radius.sub(cone)))
    .oneMinus()
    .mul(smoothstep(0.28, 0.5, phase).oneMinus());
  const disk = smoothstep(0, 0.105, phase)
    .oneMinus()
    .mul(smoothstep(0.18, 0.55, radius).oneMinus());
  const ring = smoothstep(0, 0.16, phase).oneMinus().mul(rim);
  const fade = smoothstep(0, 1, t.add(turbulent.w.mul(0.13))).oneMinus();
  const warm = exp(z.mul(-0.29));
  const core = vec3(1, 0.193, 0.036).mul(warm).mul(0.67);
  const layer = mix(vec3(0.86, 0.21, 0.035), vec3(0.31, 0.15, 0.245), smoothstep(0, 7, z))
    .mul(rim.mul(0.38).add(0.095))
    .mul(exp(z.mul(-0.033)));
  const gas = core.add(layer).mul(turbulent.z.mul(0.58).add(0.95));
  const hot = vec3(1, 0.366, 0.112)
    .mul(shock.mul(0.53).add(disk.mul(3.25)).add(ring.mul(1.05)))
    .mul(coherence);
  return gas.add(hot).mul(shear).mul(fade);
}

export function createPlume(
  engine: Engine,
  bag: DisposableBag,
  transmission: (to: Point) => Scalar = () => float(1),
) {
  const noise = bag.track(noiseVolume());
  const background = new THREE.FramebufferTexture(1, 1);
  background.magFilter = background.minFilter = THREE.LinearFilter;
  const scene = viewportTexture(screenUV, float(0), background);
  bag.add(() => scene.value.dispose());

  const material = emissiveMaterial();
  material.side = THREE.BackSide;
  // The displaced framebuffer sample already contains the background.
  material.blendDst = THREE.ZeroFactor;
  material.fragmentNode = Fn(() => {
    const power = engine.x;
    const burn = engine.y;
    const spacing = engine.z;
    const time = engine.w;
    const start = positionLocal;
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const ray = normalize(eye.sub(start)).toConst();
    // The external camera can enter the jet. End the integration at the
    // actual near plane and feather the last few metres before the lens.
    const depth = positionView.z.negate();
    const limit = length(eye.sub(start))
      .mul(max(0, depth.sub(cameraNear)).div(depth))
      .toConst();
    const path = min(pathLength(start, ray), limit).toConst();
    const mid = start.add(ray.mul(path.mul(0.5))).toConst();
    const visibility = transmission(modelWorldMatrix.mul(vec4(mid, 1)).xyz).toConst();
    const flow = (p: Point, scale: number, speed: number) =>
      texture3DLevel(
        noise,
        p.mul(vec3(scale, scale, scale * 0.45)).sub(vec3(0, 0, time.mul(speed))),
        float(0),
      ).sub(0.5);

    // Dry thrust still shimmers. A single displaced background sample is
    // enough here, with the change in angle falling off at long range.
    const wake = flow(mid, 0.19, 0.59).xy.add(flow(mid, 0.58, 1.09).zw.mul(0.46));
    const haze = smoothstep(0.12, 1.4, mid.z)
      .mul(smoothstep(3, REACH, mid.z).oneMinus())
      .mul(smoothstep(0.74, 1.8, length(mid.xy)).oneMinus())
      .mul(smoothstep(0, 2, path))
      .mul(smoothstep(0, 14, limit.sub(path.mul(0.5))))
      .mul(power.mul(0.54).add(0.18))
      .mul(visibility);
    const distortion = min(0.006, float(0.084).div(length(positionView)));
    const uv = screenUV.add(wake.mul(distortion).mul(haze).mul(screenSize.y).div(screenSize));
    const radiance = vec3(0).toVar();

    const reach = spacing.mul(burn.mul(5.22).add(1.35)).toConst();
    const firstZ = min(start.z, start.z.add(ray.z.mul(path)));
    If(burn.greaterThan(0.001).and(firstZ.lessThan(reach.mul(1.1))), () => {
      const taps = int(ceil(path.mul(3.8)).clamp(14, 72)).toConst();
      const step = path.div(float(taps)).toConst();
      Loop({ start: int(0), end: taps }, ({ i }) => {
        const distance = step.mul(float(i).add(0.5)).toConst();
        const p = start.add(ray.mul(distance)).toConst();
        const turbulent = flow(p, 0.127, 0.46)
          .add(flow(p, 0.35, 0.93).mul(0.45))
          .toConst();
        const emission = emissionAt(p, turbulent, spacing, reach);
        radiance.addAssign(emission.mul(smoothstep(0, 16, limit.sub(distance))));
      });
      radiance.mulAssign(step.mul(burn).mul(1.06));
    });
    return vec4(radiance.mul(visibility).add(scene.sample(uv).rgb), 0);
  })();
  const volume = new THREE.CylinderGeometry(RADIUS, RADIUS, REACH, 48);
  volume.rotateX(Math.PI / 2).translate(0, 0, REACH / 2);
  const plume = new THREE.Mesh(volume, material);
  plume.name = 'F135_Plume';
  plume.renderOrder = 2;
  return plume;
}
