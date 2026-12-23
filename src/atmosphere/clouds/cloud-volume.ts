import {
  abs,
  Break,
  clamp,
  dot,
  exp,
  float,
  fract,
  Fn,
  If,
  instanceIndex,
  Loop,
  max,
  mix,
  pow,
  select,
  sqrt,
  smoothstep,
  texture3DLevel,
  textureStore,
  uint,
  uniform,
  uvec3,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  EARTH_CURVATURE_FACTOR,
  LOCAL_SUN_OFFSET_M,
  WEATHER_WORLD_SPAN,
  type AtmosphereUniforms,
} from '../atmosphere-uniforms';
import { cloudDisplacement } from './cloud-motion';
import { createCloudField } from './cloud-density-shader';
import { createCloudWindow } from './cloud-window';

type Position = THREE.Node<'vec3'>;

function createCascade(u: AtmosphereUniforms, side: number, layers: number, spacing: number) {
  const span = side * spacing;
  const window = createCloudWindow(side, spacing);
  const center = uniform(window.center);
  const origin = uniform(window.origin);
  const wrap = uniform(window.wrap);
  const keepField = uniform(window.keepField);
  const keepLight = uniform(window.keepLight);
  const outside = (uv: Position, box: THREE.Node<'vec4'>) =>
    uv.x
      .lessThan(box.x)
      .or(uv.y.lessThan(box.y))
      .or(uv.x.greaterThan(box.z))
      .or(uv.y.greaterThan(box.w));
  const address = (uv: Position, stride = 1) =>
    uvec3(vec3(fract(uv.xy.add(wrap)).mul(side / stride), uv.z.mul(layers / stride)));
  const wrapped = (uv: Position) => vec3(uv.xy.add(wrap), uv.z);
  const field = new THREE.Storage3DTexture(side, side, layers);
  const light = new THREE.Storage3DTexture(side, side, layers);
  const diffuse = new THREE.Storage3DTexture(side / 4, side / 4, layers / 4);
  for (const grid of [field, light, diffuse]) grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
  diffuse.name = 'Clouds.diffuse.' + spacing;
  field.name = 'Clouds.field.' + spacing;
  light.name = 'Clouds.light.' + spacing;
  const base = u.uCloudBase.sub(400);
  const height = u.uCloudTop.sub(base).add(280);
  const texel = (width = side) => {
    const row = instanceIndex.div(uint(width));
    return uvec3(instanceIndex.mod(uint(width)), row.mod(uint(width)), row.div(uint(width)));
  };
  const uvw = (p: Position) => vec3(p.xz.sub(origin).div(span).add(0.5), p.y.sub(base).div(height));
  const distanceFromCenter = (p: Position) => abs(p.xz.sub(center).div(span));
  const count = side * side * layers;
  const column = createCloudField(u);
  const voxelUV = (index: THREE.Node<'uvec3'>, stride = 1) =>
    vec3(index)
      .add(0.5)
      .div(vec3(side / stride, side / stride, layers / stride));
  const bakeField = Fn(() => {
    const index = texel().toConst();
    const uv = voxelUV(index).toConst();
    If(outside(uv, keepField), () => {
      const xz = uv.xy.sub(0.5).mul(span).add(center).toConst();
      const pos = vec3(xz.x, uv.z.mul(height).add(base), xz.y);
      textureStore(field, address(uv), column(pos)).toWriteOnly();
    });
  })()
    .compute(count)
    .setName(field.name);

  const bakeLight = Fn(() => {
    const index = texel().toConst();
    const start = voxelUV(index).toConst();
    If(outside(start, keepLight), () => {
      const dir = vec3(u.uLightDir.xz.div(span), u.uLightDir.y.div(height)).toConst();
      const sigma = u.uCloudSigma.mul(u.uCloudDensityMult).toConst();
      const sunPath = float(0).toVar();
      const distance = float(96).toVar();
      const step = float(84).toVar();
      Loop(18, () => {
        const t = distance.add(step.mul(0.5)).toConst();
        const uv = start.add(dir.mul(t)).toConst();
        const edge = max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5)));
        const inside = smoothstep(float(0.47), float(0.5), edge).oneMinus();
        const up = t.mul(t).mul(EARTH_CURVATURE_FACTOR).div(height);
        const position = uv.add(vec3(0, 0, up)).toConst();
        If(
          position.z
            .greaterThanEqual(1)
            .or(edge.greaterThanEqual(0.5))
            .or(sunPath.mul(sigma).greaterThan(106)),
          () => {
            Break();
          },
        );
        const hit = texture3DLevel(field, wrapped(position), float(0));
        sunPath.addAssign(hit.a.mul(step).mul(inside));
        distance.addAssign(step);
        step.mulAssign(1.262);
      });
      const tau = sunPath.mul(sigma).toConst();
      const cover = (dx: number, dz: number, dy: number) =>
        texture3DLevel(
          field,
          wrapped(start.add(vec3(dx / span, dz / span, float(dy).div(height)))),
          float(0),
        ).a;
      const sky = cover(0, 0, 106)
        .mul(0.32)
        .add(cover(120, -68, 318).mul(0.3))
        .add(cover(-312, 261, 784).mul(0.23))
        .add(cover(71, -566, 1490).mul(0.15));
      const lower = cover(0, 0, -123)
        .mul(0.29)
        .add(cover(-101, 144, -294).mul(0.27))
        .add(cover(379, 217, -172).mul(0.24))
        .add(cover(-657, -523, -363).mul(0.2));

      const visibility = exp(vec3(tau.mul(-0.104), sky.mul(-4.12), lower.mul(-3.72)));
      const margin = texture3DLevel(
        field,
        wrapped(start.add(dir.mul(LOCAL_SUN_OFFSET_M))),
        float(0),
      ).r;
      textureStore(light, address(start), vec4(visibility, margin)).toWriteOnly();
    });
  })()
    .compute(count)
    .setName(light.name);

  const bakeDiffuse = Fn(() => {
    const index = texel(side / 4).toConst();
    const centerUV = voxelUV(index, 4).toConst();
    const gather = (radius: number) => {
      const result = vec3(0).toVar();
      for (const [x, y, z] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ] as const) {
        const sampleUV = centerUV.add(
          vec3((x * radius) / side, (y * radius) / side, (z * radius) / layers),
        );
        const sector = texture3DLevel(light, wrapped(sampleUV), float(0)).toConst();
        const mass = smoothstep(float(0.411), float(0.765), sector.a);
        result.addAssign(vec3(sector.gb, mass.mul(sqrt(sector.r))));
      }
      return result.mul(1 / 6).toConst();
    };
    const adjacent = gather(1.55);
    const broad = gather(4.6);
    textureStore(
      diffuse,
      address(centerUV, 4),
      vec4(adjacent.z, broad.z, mix(adjacent.xy, broad.xy, float(0.38))),
    ).toWriteOnly();
  })()
    .compute(count / 64)
    .setName(diffuse.name);

  function update(
    renderer: THREE.WebGPURenderer,
    x: number,
    z: number,
    fieldChanged: boolean,
    lightChanged: boolean,
  ) {
    const rebuild = window.move(
      x,
      z,
      fieldChanged,
      lightChanged,
      u.uLightDir.value,
      u.uCloudTop.value - u.uCloudBase.value + 680,
    );
    if (rebuild) void renderer.compute(bakeField);
    if (rebuild || lightChanged) {
      void renderer.compute(bakeLight);
      void renderer.compute(bakeDiffuse);
    }
  }
  function dispose() {
    bakeField.dispose();
    bakeLight.dispose();
    bakeDiffuse.dispose();
    diffuse.dispose();
    field.dispose();
    light.dispose();
  }
  return { field, light, diffuse, uvw, distanceFromCenter, update, dispose };
}

export function createCloudVolume(u: AtmosphereUniforms) {
  const near = createCascade(u, 256, 56, 160);
  const far = createCascade(u, 208, 32, 1200);
  let lastCoverage = -1;
  let lastLayerTop = -1;
  let lastBase = -1;
  let lastClearance = -1;
  let lastSheet = -1;
  let lastStorm = -1;
  let lastSigma = -1;
  const lastSun = new THREE.Vector3();
  const lastHero = new THREE.Vector2();

  function update(renderer: THREE.WebGPURenderer) {
    if (u.uCloudsEnabled.value < 0.5) return;
    const x = u.uCameraPos.value.x + u.uWindOffset.value.x * WEATHER_WORLD_SPAN;
    const z = u.uCameraPos.value.z + u.uWindOffset.value.y * WEATHER_WORLD_SPAN;
    const sigma = u.uCloudDensityMult.value * u.uCloudSigma.value;
    const shapeChanged =
      Math.abs(lastCoverage - u.uCloudCoverage.value) > 0.0001 ||
      Math.abs(lastLayerTop - u.uCloudTop.value) > 105 ||
      lastBase !== u.uCloudBase.value ||
      lastSheet !== u.uOvercastMix.value ||
      lastStorm !== u.uStormDarkening.value ||
      lastClearance !== u.uHeroClearance.value ||
      !lastHero.equals(u.uHeroClearPos.value);
    const lightChanged = lastSun.distanceToSquared(u.uLightDir.value) > 1e-6 || sigma !== lastSigma;
    near.update(renderer, x, z, shapeChanged, lightChanged);
    far.update(renderer, x, z, shapeChanged, lightChanged);
    if (shapeChanged) {
      lastCoverage = u.uCloudCoverage.value;
      lastLayerTop = u.uCloudTop.value;
      lastBase = u.uCloudBase.value;
      lastSheet = u.uOvercastMix.value;
      lastStorm = u.uStormDarkening.value;
      lastClearance = u.uHeroClearance.value;
      lastHero.copy(u.uHeroClearPos.value);
    }
    if (lightChanged) {
      lastSigma = sigma;
      lastSun.copy(u.uLightDir.value);
    }
  }

  const offset = u.uWindOffset.mul(WEATHER_WORLD_SPAN);
  const toWeather = (p: Position) => {
    const delta = p.xz.sub(u.uCameraPos.xz);
    const curved = dot(delta, delta).mul(EARTH_CURVATURE_FACTOR);
    return p.add(vec3(offset.x, curved, offset.y));
  };

  const advect = (p: Position) => p.add(cloudDisplacement(u, p, u.uCloudFlow));

  const layerSample = (channel: 'field' | 'light' | 'diffuse') =>
    Fn(([p, blend]: [Position, THREE.Node<'float'>]) => {
      const result = vec4(0).toVar();
      If(blend.lessThan(1), () => {
        result.assign(texture3DLevel(near[channel], near.uvw(p), float(0)));
      });
      If(blend.greaterThan(0), () => {
        const coarse = texture3DLevel(far[channel], far.uvw(p), float(0));
        result.assign(mix(result, coarse, blend));
      });
      return result;
    });
  const sampleField = layerSample('field');
  const sampleLight = layerSample('light');
  const sampleDiffuse = layerSample('diffuse');
  const transmission = (solar: THREE.Node<'float'>) => {
    const square = solar.mul(solar);
    return square.mul(square).mul(square).mul(0.55).add(solar.mul(0.34)).add(sqrt(solar).mul(0.11));
  };
  const cascadeWeight = (p: Position) => {
    const d = p.xz.sub(u.uCameraPos.xz).sub(offset);
    return smoothstep(float(11500 ** 2), float(18600 ** 2), dot(d, d));
  };
  const sunlight = Fn(([p]: [Position]) => {
    const lift = max(float(0), u.uCloudBase.sub(375).sub(p.y));
    const t = lift.div(max(u.uLightDir.y, float(0.038)));
    const entry = p.add(vec3(u.uLightDir.x.mul(t), lift, u.uLightDir.z.mul(t))).toConst();
    const low = mix(u.uCloudBase, u.uCloudTop, float(0.27));
    const run = max(float(0), low.sub(entry.y)).div(max(u.uLightDir.y, float(0.1)));
    const anchor = entry.add(u.uLightDir.mul(run)).toConst();
    const shift = cloudDisplacement(u, anchor, u.uCloudFlow).toConst();
    const below = smoothstep(u.uCloudBase, low, entry.y).oneMinus();
    const along = shift.y.mul(below).div(max(u.uLightDir.y, float(0.1)));
    const shadow = entry.add(shift).sub(u.uLightDir.mul(along)).toConst();
    const visibility = sampleLight(shadow, cascadeWeight(shadow)).toConst();
    const edge = far.distanceFromCenter(entry);
    const fade = smoothstep(float(0.39), float(0.49), max(edge.x, edge.y));
    const through = transmission(visibility.r);
    return mix(through, float(1), fade);
  });
  const surfaceLight = Fn(([xz, height]: [THREE.Node<'vec2'>, THREE.Node<'float'>]) => {
    const surface = float(1).toVar();
    If(u.uCloudsEnabled.greaterThan(0.5).and(u.uLightDir.y.greaterThan(0)), () => {
      const pos = vec3(xz.x.add(offset.x), height.add(70), xz.y.add(offset.y));
      surface.assign(float(0.24).add(sunlight(pos).mul(0.76)));
    });
    return clamp(surface, float(0), float(1));
  });

  const reflect = (bothHemispheres: boolean) =>
    Fn(([origin, rd, clear]: [Position, Position, Position]) => {
      const downward = rd.y.lessThan(0);
      const sign = bothHemispheres ? select(downward, float(-1), float(1)) : float(1);
      const sky = (
        bothHemispheres
          ? mix(
              u.uGroundBounceColor.mul(0.71),
              clear,
              smoothstep(float(-0.38), float(-0.012), rd.y),
            )
          : clear
      ).toVar();
      const visible = bothHemispheres ? abs(rd.y) : rd.y;
      If(u.uCloudsEnabled.greaterThan(0.5).and(visible.greaterThan(0.01)), () => {
        const start = toWeather(origin).toConst();
        const delta = origin.xz.sub(u.uCameraPos.xz);
        const b = rd.y.add(dot(delta, rd.xz).mul(2 * EARTH_CURVATURE_FACTOR)).toConst();
        const a4 = dot(rd.xz, rd.xz)
          .mul(4 * EARTH_CURVATURE_FACTOR)
          .toConst();
        const tint = u.uCloudBaseAmbient.mul(0.55).add(u.uGroundBounceColor.mul(0.11));
        const sun = u.uLightColor
          .mul(
            pow(max(float(0), dot(rd, u.uLightDir)), float(6))
              .mul(1.7)
              .add(0.37),
          )
          .toConst();
        const trans = float(1).toVar();
        const cloud = vec3(0).toVar();
        Loop(3, ({ i }) => {
          const h = float(i).mul(0.227).add(0.105);
          const layer = bothHemispheres ? select(downward, h.oneMinus(), h) : h;
          const target = mix(u.uCloudBase, u.uCloudTop, layer);
          const height = target.sub(start.y);
          const dh = max(float(0), height.mul(sign)).toConst();
          const discriminant = b.mul(b).add(a4.mul(dh).mul(sign)).toConst();
          const dist = dh
            .mul(2)
            .div(max(float(0.02), b.mul(sign).add(sqrt(max(float(0), discriminant)))))
            .toConst();
          const hit = bothHemispheres ? smoothstep(float(0), float(0.001), discriminant) : float(1);
          const parcel = vec3(
            start.x.add(rd.x.mul(dist)),
            target,
            start.z.add(rd.z.mul(dist)),
          ).toConst();
          const p = advect(parcel).toConst();
          const blend = cascadeWeight(p).toConst();
          const field = sampleField(p, blend).toConst();
          const edge = far.distanceFromCenter(p);
          const distanceFade = smoothstep(float(0.33), float(0.49), max(edge.x, edge.y))
            .oneMinus()
            .mul(smoothstep(float(9000), float(88000), dist).oneMinus());
          const extinction = field.a
            .mul(u.uCloudDensityMult)
            .mul(u.uCloudSigma)
            .mul(distanceFade)
            .mul(hit)
            .mul(smoothstep(float(0), float(80), dh));
          const alpha = exp(extinction.mul(-97)).oneMinus().toConst();
          const light = sampleLight(p, blend).toConst();
          const scatter = tint.mul(light.g.mul(0.64).add(0.36)).add(sun.mul(transmission(light.r)));
          cloud.addAssign(scatter.mul(trans).mul(alpha));
          trans.mulAssign(alpha.oneMinus());
        });
        sky.assign(sky.mul(trans).add(cloud));
      });
      return sky;
    });

  return {
    update,
    dispose() {
      near.dispose();
      far.dispose();
    },
    reflection: reflect(false),
    environment: reflect(true),
    toWeather,
    advect,
    sampleField,
    sampleLight,
    sampleDiffuse,
    cascadeWeight,
    sunlight,
    surfaceLight,
  };
}
export type CloudVolume = ReturnType<typeof createCloudVolume>;
