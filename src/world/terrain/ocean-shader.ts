import {
  abs,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  floor,
  Fn,
  max,
  min,
  mix,
  normalize,
  pow,
  reflect,
  smoothstep,
  step,
  vec2,
  vec3,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { MOON_DIRECTION } from '@/config/celestial';
import type { CloudReflectionSampleFn } from '@/contracts';
import type { HarborSample } from '../city/city-reflections';
import type { TerrainShaderUniforms } from './terrain-dem-sampler';
import { fbm3TSL, hash21TSL, vnoise2TSL } from './terrain-geometry';

type Scalar = THREE.Node<'float'>;
type Pair = THREE.Node<'vec2'>;
type RGB = THREE.Node<'vec3'>;

// Wavelength, direction, RMS slope. Gravity waves travel at different phase speeds.
// Small waves transition into unresolved slope variance instead of aliasing at altitude.
const WAVES = [
  [329, 0.65, 0.011],
  [206, 1.23, 0.017],
  [138, 0.41, 0.022],
  [91, 0.92, 0.025],
  [63, -0.54, 0.019],
  [43, 0.78, 0.023],
  [26, 1.39, 0.022],
  [17, 0.17, 0.018],
] as const;

// Compact, overlapping gradient kernels on a triangular lattice keep specular
// highlights continuous in every direction, including straight down the sun path.
const gustNoise = Fn(([p]: [Pair]) => {
  const skew = p.x.add(p.y).mul(0.3660254);
  const cell = floor(p.add(skew)).toVar();
  const a = p.sub(cell).add(cell.x.add(cell.y).mul(0.21132487)).toVar();
  const side = step(a.y, a.x);
  const middle = vec2(side, side.oneMinus()).toVar();
  const b = a.sub(middle).add(0.21132487);
  const c = a.sub(0.57735027);
  function corner(offset: Pair, id: Pair) {
    const r = hash21TSL(id).mul(4).sub(2).toVar();
    const g = vec2(abs(r).sub(1), abs(abs(r.add(1)).sub(2)).sub(1));
    const k = max(float(0), float(0.5).sub(dot(offset, offset)));
    const k2 = k.mul(k);
    return k2.mul(k2).mul(dot(g, offset));
  }
  return corner(a, cell)
    .add(corner(b, cell.add(middle)))
    .add(corner(c, cell.add(1)))
    .mul(38)
    .add(0.5);
});

function waveNormal(xz: Pair, footprint: Scalar, time: Scalar, seaState: Scalar, patch: Scalar) {
  const slope = vec2(0).toVar();
  const wind = vec2(0.842, 0.54);
  const drift = xz.sub(wind.mul(time.mul(3.3)));
  const lanes = vec2(dot(drift, wind), dot(drift, vec2(-0.54, 0.842)));
  const gusts = lanes.mul(vec2(0.0027, 0.0063)).add(patch.mul(vec2(1.28, -1.57)));
  const streak = gustNoise(gusts).toVar();
  const small = gustNoise(drift.mul(0.0138).add(streak.mul(1.45)));
  const ripples = mix(
    streak,
    small,
    smoothstep(float(10), float(58), footprint).oneMinus().mul(0.41),
  ).toVar();
  const p = xz
    .add(vec2(patch.mul(155).add(ripples.mul(13)), patch.mul(-100).add(ripples.mul(17))))
    .toVar();
  for (const [wavelength, angle, amplitude] of WAVES) {
    const dir = vec2(Math.cos(angle), Math.sin(angle));
    const k = (2 * Math.PI) / wavelength;
    const phase = dot(p, dir)
      .mul(k)
      .sub(time.mul(Math.sqrt(9.81 * k)));
    const resolved = smoothstep(
      float(0.16 * wavelength),
      float(0.54 * wavelength),
      footprint,
    ).oneMinus();
    slope.addAssign(dir.mul(cos(phase).mul(amplitude).mul(resolved)));
  }
  const chop = vec2(
    gustNoise(xz.mul(0.071).sub(time.mul(vec2(0.17, 0.12)))),
    gustNoise(lanes.mul(vec2(0.065, 0.104)).add(71)),
  ).sub(0.5);
  slope.addAssign(chop.mul(smoothstep(float(3), float(15), footprint).oneMinus().mul(0.16)));
  slope.mulAssign(seaState);
  // Wind rows drift with the water, independent of the aircraft and camera.
  // Retire them before their narrow axis becomes subpixel.
  const rows = gustNoise(lanes.mul(vec2(0.024, 0.073)).add(small.mul(1.2)));
  const detail = rows
    .sub(0.5)
    .mul(smoothstep(float(1.2), float(5.0), footprint).oneMinus())
    .mul(clamp(seaState.mul(1.8), float(0.48), float(1)));
  return { n: normalize(vec3(slope.x, 1, slope.y)).toVar(), ripples, detail };
}

export function classifyCoast(
  dem: THREE.Node<'vec4'>,
  rawSat: RGB,
  reference: RGB,
  inBaseColor: Scalar,
  tropical: Scalar,
) {
  const hC = dem.x;
  // A DEM coverage edge is unbiased by adjacent cliff height. Inside that
  // footprint only, follow the higher-resolution image to recover inlets and spits.
  const waterEvidence = smoothstep(
    float(0.002),
    float(0.042),
    min(rawSat.b, rawSat.g).sub(rawSat.r.mul(1.09)),
  ).toVar();
  const blueDominance = rawSat.b.sub(max(rawSat.r, rawSat.g));
  const navy = smoothstep(float(0.16), float(0.41), blueDominance.div(rawSat.b.add(0.004)))
    .mul(smoothstep(float(0.004), float(0.012), rawSat.b))
    .mul(smoothstep(float(0.04), float(0.12), rawSat.r).oneMinus());
  const waterSignal = max(waterEvidence, navy).mul(inBaseColor);
  // Elevation products can contain positive shelves across entire lagoons.
  // Require a strong marine spectrum to override the DEM outside the tidal band.
  const cyan = smoothstep(float(0.04), float(0.16), min(rawSat.b, rawSat.g).sub(rawSat.r));
  // Adjacent imagery surveys can switch from sunglint to near-black open ocean
  // mid-tile. Use the regional water colour as a reference across those cuts.
  const blueWater = smoothstep(float(0.002), float(0.022), reference.b.sub(reference.r)).mul(
    smoothstep(float(0.006), float(0.034), reference.r).oneMinus(),
  );
  const offshore = max(
    blueWater,
    smoothstep(float(0.006), float(0.032), max(reference.g, reference.r)).oneMinus(),
  )
    .mul(smoothstep(float(0.002), float(0.018), rawSat.g.sub(rawSat.b)).oneMinus())
    .mul(smoothstep(float(0.04), float(0.16), rawSat.r.sub(rawSat.b)).oneMinus());
  const lagoon = max(max(navy, cyan), offshore)
    .mul(tropical)
    .mul(smoothstep(float(58), float(148), hC).oneMinus())
    .mul(inBaseColor);
  const tidal = smoothstep(float(2), float(12), hC).oneMinus();
  const edge = dem.w.add(waterSignal.oneMinus().sub(0.5).mul(0.38));
  const sea = max(
    smoothstep(float(0.16), float(0.84), edge).oneMinus(),
    max(tidal.mul(waterSignal), lagoon),
  ).toVar();

  return { sea, waterEvidence };
}

export function shadeWater(
  u: TerrainShaderUniforms,
  sampleReflection: CloudReflectionSampleFn,
  sampleHarbor: HarborSample,
  position: RGB,
  view: RGB,
  dem: THREE.Node<'vec4'>,
  imagery: RGB,
  reference: RGB,
  nearReference: RGB,
  survey: RGB,
  footprint: Scalar,
  sunlight: Scalar,
  lake: Scalar,
  bank: Scalar,
  trust: Scalar,
  flash: Scalar,
): RGB {
  const {
    uWindStrength,
    uSkyColor,
    uHorizonColor,
    uHorizonWarmColor,
    uSunColor,
    uSunDir,
    uElapsed,
    uRainWetness,
    uTropical,
  } = u;
  const xz = position.xz.add(u.uOceanOffset).toVar();
  const wind = clamp(uWindStrength, float(0.25), float(1.75)).toVar();
  const swell = vec2(dot(xz, vec2(0.00057, 0.00041)), dot(xz, vec2(-0.0012, 0.00164)));
  const patch = fbm3TSL(swell.sub(uElapsed.mul(vec2(0.007, 0.002)))).toVar();
  const gust = smoothstep(float(0.16), float(0.85), patch);
  const state = wind
    .mul(gust.mul(0.75).add(0.68))
    .mul(mix(float(1), float(0.48), lake))
    .toVar();
  const { n, ripples, detail } = waveNormal(xz, footprint, uElapsed, state, patch);

  const sun = uSunColor
    .mul(sunlight)
    .mul(smoothstep(float(-0.005), float(0.07), uSunDir.y))
    .toVar();
  const upLight = sun
    .mul(max(uSunDir.y, float(0)))
    .add(uSkyColor.mul(0.76))
    .toVar();
  // Terrarium has isolated sub-metre elevations on open water. A surveyed
  // coastline controls the shelf, so these samples cannot form phantom reefs.
  const depth = mix(max(dem.x.negate(), float(10)), bank.mul(0.13).add(0.85), trust);
  const bed = depth.mul(patch.mul(0.56).add(0.72)).add(uTropical.oneMinus().mul(3.5));
  const transmission = exp(vec3(-0.32, -0.145, -0.105).mul(bed)).toVar();
  const openWater = mix(color('#16363c'), color('#244b50'), patch);
  const deep = mix(openWater, mix(color('#063450'), color('#105060'), patch), uTropical);
  const shallows = mix(
    mix(color('#284043'), color('#384d4c'), patch),
    mix(color('#295253'), color('#44877e'), patch),
    uTropical,
  );
  const volume = mix(deep, shallows, transmission);
  // Offshore surveys may contain a sunglint line, cloud, or an abrupt
  // black fill. Two progressively wider footprints classify the water mass
  // without smearing the high-resolution sand bars across the reef edge.
  const reefColor = (photo: RGB) =>
    smoothstep(float(0.024), float(0.14), min(photo.g, photo.b).sub(photo.r));
  const regional = reefColor(reference).toVar();
  const local = reefColor(nearReference).toVar();
  const reef = reefColor(imagery).toVar();
  // Reconstruct reflected reef colour from the blue-green return. Reject
  // survey exposure shifts in red while retaining local sand and coral texture.
  const shoal = (photo: RGB) => photo.g.mul(0.71).add(photo.b.mul(0.29)).sub(photo.r.mul(0.36));
  const sand = shoal(imagery).toVar();
  const basin = shoal(survey).toVar();
  const surrounding = smoothstep(float(0.054), float(0.26), basin);
  const cloud = smoothstep(float(0.36), float(0.79), nearReference.r)
    .mul(local.oneMinus())
    .mul(reef.oneMinus());
  const shallow = smoothstep(float(0.045), float(0.23), sand).mul(
    max(surrounding, max(reef, local)),
  );
  const depthTint = mix(sand, basin, cloud.mul(0.9)).mul(1.88).add(patch.sub(0.5).mul(0.11));
  const pigment = mix(
    color('#006483'),
    color('#19c7c0'),
    smoothstep(float(0.06), float(0.74), depthTint),
  );
  const palette = mix(pigment, color('#a0e2d6'), smoothstep(float(0.44), float(1.25), depthTint));
  const contrast = clamp(sand.sub(shoal(nearReference)).mul(1.2), float(-0.26), float(0.23));
  const sandBars = palette.mul(contrast.mul(cloud.oneMinus()).add(1)).mul(vec3(0.86, 0.8, 0.92));
  const bathymetry = max(shallow, reef.mul(0.9)).mul(0.9).add(regional.mul(0.1));
  const coral = mix(deep.mul(vec3(0.84, 0.96, 1.25)), sandBars, bathymetry);
  const coastal = smoothstep(float(0.014), float(0.083), survey.g.sub(survey.r)).mul(
    smoothstep(float(0.07), float(0.2), survey.r).oneMinus(),
  );
  const minerals = mix(volume, mix(color('#153941'), color('#35584e'), patch), coastal.mul(0.31));
  const nearLand = smoothstep(float(0), mix(float(53), float(196), patch), bank)
    .oneMinus()
    .mul(trust);
  const reefWater = mix(
    coral,
    mix(color('#116685'), color('#20828a'), patch),
    nearLand.mul(0.27).mul(bathymetry.oneMinus()),
  );
  const seawater = mix(minerals, reefWater, uTropical);
  const sediment = smoothstep(float(-0.006), float(0.044), survey.g.sub(survey.b.mul(0.72)));
  const lakeBody = mix(color('#103242'), color('#354e43'), sediment).mul(patch.mul(0.46).add(0.77));
  // Turbid coastal water scatters light back out of the column. The broad
  // wind streaks should remain legible from the narrow survey lens.
  const shoalScatter = smoothstep(float(50), float(520), bank)
    .oneMinus()
    .mul(trust)
    .mul(lake.oneMinus());
  const backscatter = mix(color('#23444c'), color('#387477'), patch)
    .mul(uTropical.oneMinus())
    .mul(shoalScatter.mul(0.19).add(0.13));
  const modulate = ripples.mul(0.16).add(0.92).mul(patch.mul(0.29).add(0.85));
  const body = mix(seawater, lakeBody, lake).add(backscatter).mul(upLight).mul(modulate);

  const reflected = reflect(view.negate(), n).toVar();
  const alignment = max(dot(reflected, uSunDir), float(0));
  const horizon = mix(uHorizonColor, uHorizonWarmColor, pow(alignment, float(2.8)));
  const sky = mix(horizon, uSkyColor, smoothstep(float(0.0), float(0.6), reflected.y)).mul(
    mix(float(0.61), float(0.92), sunlight),
  );
  const ndv = clamp(dot(n, view), float(0.025), float(1));
  const fresnel = pow(ndv.oneMinus(), float(5)).mul(0.96).add(0.0204);
  const envRay = normalize(
    mix(vec3(view.x.negate(), view.y, view.z.negate()), reflected, float(0.49)),
  );
  const reflectedSky = sampleReflection(position, envRay, sky);
  const environment = sampleHarbor(reflectedSky, position, n, bank);
  const surface = mix(body, environment, fresnel).mul(detail.mul(0.76).add(1)).toVar();

  // Gaussian slope distribution of unresolved facets. View-dependent masking
  // keeps the glitter path narrow at low sun and finite at the horizon.
  const moon = smoothstep(float(-0.19), float(-0.07), uSunDir.y).oneMinus();
  const moonDir = vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z);
  const key = uSunDir.y.lessThan(-0.07).select(moonDir, uSunDir);
  const half = normalize(view.add(key)).toVar();
  const ndh = clamp(dot(n, half), float(0.01), float(1));
  const slopeSq = ndh.mul(ndh).reciprocal().sub(1);
  const variance = state.mul(0.031).add(0.009).add(uRainWetness.mul(0.012)).toVar();
  const distribution = exp(slopeSq.negate().div(variance)).div(variance.mul(Math.PI));
  const specF = pow(clamp(dot(view, half), float(0), float(1)).oneMinus(), float(5))
    .mul(0.98)
    .add(0.0204);
  const sunBreak = smoothstep(float(0.19), float(0.86), ripples.mul(0.68).add(patch.mul(0.32)));
  const glitter = mix(float(0.58), float(1.53), sunBreak);
  const glint = distribution.mul(specF).mul(glitter).div(ndv.mul(3.6).add(0.22));
  const reflectedLight = sun.add(vec3(0.029, 0.052, 0.092).mul(moon).mul(sunlight));
  surface.addAssign(reflectedLight.mul(glint.mul(1.26).div(glint.mul(0.34).add(1))));

  const foamNoise = vnoise2TSL(xz.mul(0.019).sub(uElapsed.mul(vec2(0.086, 0.025))));
  const runup = bank.add(ripples.mul(10)).sub(foamNoise.mul(14));
  const cresting = cos(runup.mul(0.35).add(uElapsed.mul(1.25)))
    .mul(0.38)
    .add(0.62);
  const breaker = smoothstep(float(0.22), float(0.83), foamNoise.mul(0.58).add(patch.mul(0.42)))
    .mul(smoothstep(float(6), state.mul(23).add(24), runup).oneMinus())
    .mul(cresting)
    .mul(trust)
    .mul(lake.oneMinus());
  const caps = smoothstep(float(0.86), float(0.99), foamNoise).mul(
    smoothstep(float(0.89), float(1.8), state),
  );
  const surfBand = max(regional, local)
    .mul(reef.oneMinus())
    .mul(uTropical)
    .mul(surrounding.mul(0.75).oneMinus());
  const highAlbedo = smoothstep(float(0.36), float(0.71), min(imagery.r, imagery.g));
  const crest = surfBand.mul(highAlbedo).mul(cloud.oneMinus()).mul(foamNoise.mul(0.35).add(0.61));
  const foam = breaker
    .mul(uTropical.mul(0.22).add(0.13))
    .add(caps.mul(0.22))
    .add(crest)
    .mul(smoothstep(float(14), float(68), footprint).oneMinus());
  return mix(surface, upLight.mul(0.78), foam).add(
    color('#b6d6ff').mul(flash).mul(fresnel.mul(0.65).add(0.04)),
  );
}
