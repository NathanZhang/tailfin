import { clamp, dot, float, length, max, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import { Vector2, type Node } from 'three/webgpu';
import { createGlobalGeoTransform } from '../geo-math';
import type { TerrainShaderUniforms } from '../terrain/terrain-dem-sampler';
import { fbm3TSL, vnoise2TSL } from '../terrain/terrain-geometry';

type Pair = Node<'vec2'>;
type RGB = Node<'vec3'>;
type Scalar = Node<'float'>;

const prismatic = createGlobalGeoTransform(44.525075, -110.83818);

export function midwayBasin({ lat, lon }: { lat: number; lon: number }) {
  const geo = createGlobalGeoTransform(lat, lon);
  return new Vector2(
    (prismatic.normX0 - geo.normX0) / geo.normPerMeter,
    (prismatic.normY0 - geo.normY0) / geo.normPerMeter,
  );
}

function vapour(u: TerrainShaderUniforms, local: Pair, view: RGB) {
  const wind = vec2(0.84, 0.54).mul(clamp(u.uWindStrength, float(0.35), float(2.2)));
  const ray = view.xz.div(max(view.y, float(0.16)));
  const optical = float(0).toVar();
  for (const height of [3, 10, 19]) {
    const p = local
      .add(ray.mul(height))
      .sub(wind.mul(height * 1.9))
      .toVar();
    const drift = p.sub(wind.mul(u.uElapsed.mul(1.7 + height * 0.048)));
    const curl = fbm3TSL(drift.mul(0.043).add(height * 2.5));
    const billows = fbm3TSL(
      drift
        .mul(0.103)
        .add(curl.mul(2.8))
        .add(height * 19),
    );
    const flecks = vnoise2TSL(drift.mul(0.68).add(billows.mul(4)));
    const density = smoothstep(
      float(0.43),
      float(0.75),
      curl.mul(0.53).add(billows.mul(0.37)).add(flecks.mul(0.1)),
    );
    const heat = smoothstep(float(12), float(55 + height * 0.8), length(p)).oneMinus();
    const vent = smoothstep(
      float(10),
      float(46 + height * 0.6),
      length(p.sub(vec2(102, -134))),
    ).oneMinus();
    optical.addAssign(density.mul(heat.mul(0.075).add(vent.mul(0.34))).mul(1.18 - height * 0.029));
  }
  return optical;
}

export function shadeThermalBasin(
  u: TerrainShaderUniforms,
  local: Pair,
  photo: RGB,
  lit: RGB,
  view: RGB,
  sun: Scalar,
  footprint: Scalar,
) {
  const range = length(local).toVar();
  const influence = smoothstep(float(74), float(157), range).oneMinus();
  const near = smoothstep(float(3), float(17), footprint).oneMinus();
  const illumination = u.uSkyColor
    .mul(0.41)
    .add(u.uSunColor.mul(max(u.uSunDir.y, float(0)).mul(sun)));
  const luminance = dot(photo, vec3(0.213, 0.715, 0.072)).toVar();
  const micro = fbm3TSL(local.mul(0.77)).sub(0.5);
  const cyan = photo.g.sub(photo.r).div(max(photo.g, float(0.035)));
  const pool = smoothstep(float(-0.025), float(0.24), cyan).mul(
    smoothstep(float(51), float(66), range).oneMinus(),
  );
  const edge = clamp(
    luminance.mul(1.24).add(range.mul(0.0087)).sub(0.124).add(micro.mul(0.036)),
    float(0),
    float(1),
  );
  const depth = mix(
    vec3(0.001, 0.05, 0.212),
    vec3(0.003, 0.422, 0.46),
    smoothstep(float(0.268), float(0.69), edge),
  );
  const shallows = mix(depth, vec3(0.289, 0.57, 0.185), smoothstep(float(0.585), float(1), edge));
  const blue = shallows.mul(illumination).add(lit.mul(0.12));
  const warmth = photo.r.sub(photo.b).div(luminance.add(0.08));
  const cover = smoothstep(float(-0.009), float(0.196), warmth.add(micro.mul(0.058))).mul(
    influence,
  );
  const ochre = mix(
    vec3(0.569, 0.112, 0.011),
    vec3(0.95, 0.342, 0.026),
    smoothstep(float(0.22), float(0.62), luminance),
  );
  const rim = smoothstep(float(0.41), float(0.67), luminance).mul(
    smoothstep(float(48), float(63), range).oneMinus(),
  );
  const mat = mix(ochre, vec3(0.86, 0.552, 0.076), rim)
    .mul(illumination)
    .mul(luminance.mul(1.31).add(0.31).add(micro.mul(0.24)));
  const beach = mix(lit, mat, cover.mul(0.88));
  const water = mix(beach, blue, pool).toVar();
  const mist = vapour(u, local, view);
  return mix(lit, mix(water, illumination.mul(vec3(0.69, 0.795, 0.81)), mist), near);
}
