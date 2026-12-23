import {
  clamp,
  dot,
  exp,
  float,
  floor,
  fract,
  Fn,
  If,
  length,
  max,
  mix,
  textureLevel,
  normalize,
  pow,
  smoothstep,
  sqrt,
  texture3DLevel,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { MOON_DIRECTION } from '@/config/celestial';
import type { AerialPerspectiveApplyFn } from '@/contracts';
import {
  DEG2RAD,
  EARTH_RADIUS_M,
  WEATHER_WORLD_SPAN,
  type AtmosphereUniforms,
  type SkyRadianceEvalFn,
} from './atmosphere-uniforms';

export interface SkyPalette {
  readonly sunColor: THREE.Color;
  readonly zenithColor: THREE.Color;
  readonly midSkyColor: THREE.Color;
  readonly horizonColor: THREE.Color;
  readonly horizonWarmColor: THREE.Color;
  readonly cloudTopAmbient: THREE.Color;
  readonly cloudBaseAmbient: THREE.Color;
  readonly groundBounceColor: THREE.Color;
  sunLightIntensity: number;
  hemiIntensity: number;
}

export function createSkyPalette(): SkyPalette {
  return {
    sunColor: new THREE.Color(),
    zenithColor: new THREE.Color(),
    midSkyColor: new THREE.Color(),
    horizonColor: new THREE.Color(),
    horizonWarmColor: new THREE.Color(),
    cloudTopAmbient: new THREE.Color(),
    cloudBaseAmbient: new THREE.Color(),
    groundBounceColor: new THREE.Color(),
    sunLightIntensity: 3.5,
    hemiIntensity: 1.0,
  };
}

const nightZenith = new THREE.Color('#080e1e');
const nightSky = new THREE.Color('#13213a');
const nightLimb = new THREE.Color('#25334d');
const nightBounce = new THREE.Color('#141926');
const twilightZenith = new THREE.Color('#182541');
const twilightMid = new THREE.Color('#445888');
const twilightHorizon = new THREE.Color('#896b79');
const twilightWarm = new THREE.Color('#f77543');
const _cDawnZenith = new THREE.Color('#1b2b51');
const _cGoldenZenith = new THREE.Color('#244675');
const _cNoonZenith = new THREE.Color('#234c86');
const _cStratosphereZenith = new THREE.Color('#102746');
const _cStormZenith = new THREE.Color('#131c2b');

const _cDawnMid = new THREE.Color('#54658c');
const _cGoldenMid = new THREE.Color('#39699e');
const _cNoonMid = new THREE.Color('#3578b4');
const _cStormMid = new THREE.Color('#233144');

const _cDawnHoriz = new THREE.Color('#ab877d');
const _cGoldenHoriz = new THREE.Color('#89aacd');
const _cNoonHoriz = new THREE.Color('#9ac2e6');
const _cStormHoriz = new THREE.Color('#4d5f73');

const _cDawnWarm = new THREE.Color('#ffa053');
const _cGoldenWarm = new THREE.Color('#ffca84');
const _cNoonWarm = new THREE.Color('#e8f3fc');
const _cStormWarm = new THREE.Color('#667789');

const _cDawnSun = new THREE.Color('#ffab60');
const _cGoldenSun = new THREE.Color('#ffdb9d');
const _cNoonSun = new THREE.Color('#fff8ed');
const _cStormSun = new THREE.Color('#b0c3d8');

const _cTopAmbGolden = new THREE.Color('#739ccd');
const _cTopAmbNoon = new THREE.Color('#83abd2');
const _cTopAmbStorm = new THREE.Color('#3e5066');

const _cBaseAmbGolden = new THREE.Color('#405372');
const _cBaseAmbNoon = new THREE.Color('#516b8c');
const _cBaseAmbStorm = new THREE.Color('#131b28');

const _cGroundClear = new THREE.Color('#455652');
const _cGroundGolden = new THREE.Color('#5f584d');
const _cGroundStorm = new THREE.Color('#151d26');
const diffuseGrey = new THREE.Color('#8e9caa');
const horizonGrey = new THREE.Color('#afbac0');
const cloudGrey = new THREE.Color('#98a7b2');
const forestBounce = new THREE.Color('#596567');

export function computeSunDirection(
  elevationDeg: number,
  azimuthDeg: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const el = THREE.MathUtils.clamp(elevationDeg, -12, 75) * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  out.set(cosEl * Math.sin(az), Math.sin(el), -cosEl * Math.cos(az)).normalize();
  return out;
}

export function updateSkyPalette(
  out: SkyPalette,
  sunElevationDeg: number,
  altitudeMeters: number,
  overcastMix: number,
  stormDarkening: number,
  sunIntensityScale: number,
  hemiIntensityScale: number,
): void {
  const dip = Math.acos(EARTH_RADIUS_M / (EARTH_RADIUS_M + Math.max(0, altitudeMeters))) / DEG2RAD;
  const el = sunElevationDeg;
  const solarDisc = THREE.MathUtils.smoothstep(el + dip, -0.4, 0.8);
  const airMass = THREE.MathUtils.smoothstep(el + dip, -0.5, 6);
  const twilight = THREE.MathUtils.smoothstep(el, -10.5, -3);
  const day = THREE.MathUtils.smoothstep(el, -3, 5);
  const goldenT = THREE.MathUtils.smoothstep(el, 2, 16);
  const noonT = THREE.MathUtils.smoothstep(el, 16, 48);

  const highAltT = THREE.MathUtils.clamp((altitudeMeters - 2500) / 9500, 0, 1);
  const altRayleighScale = Math.exp(-Math.max(0, altitudeMeters) / 14500);
  const stormBlend = THREE.MathUtils.clamp(overcastMix * 0.65 + stormDarkening * 0.55, 0, 0.96);

  out.zenithColor
    .copy(_cDawnZenith)
    .lerp(_cGoldenZenith, goldenT)
    .lerp(_cNoonZenith, noonT)
    .lerp(_cStratosphereZenith, highAltT * 0.88)
    .lerp(_cStormZenith, stormBlend)
    .multiplyScalar(
      THREE.MathUtils.lerp(1.0, 0.72, highAltT) *
        (0.84 + 0.16 * altRayleighScale) *
        (1.0 - stormDarkening * 0.44),
    );

  out.midSkyColor
    .copy(_cDawnMid)
    .lerp(_cGoldenMid, goldenT)
    .lerp(_cNoonMid, noonT)
    .lerp(_cStormMid, stormBlend)
    .multiplyScalar(THREE.MathUtils.lerp(1.0, 0.78, highAltT) * (1.0 - stormDarkening * 0.4));

  out.horizonColor
    .copy(_cDawnHoriz)
    .lerp(_cGoldenHoriz, goldenT)
    .lerp(_cNoonHoriz, noonT)
    .lerp(_cStormHoriz, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.42);

  out.horizonWarmColor
    .copy(_cDawnWarm)
    .lerp(_cGoldenWarm, goldenT)
    .lerp(_cNoonWarm, noonT)
    .lerp(_cStormWarm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.46);

  out.sunColor
    .copy(_cDawnSun)
    .lerp(_cGoldenSun, goldenT)
    .lerp(_cNoonSun, noonT)
    .lerp(_cStormSun, stormBlend * 0.82);

  out.cloudTopAmbient
    .copy(_cTopAmbGolden)
    .lerp(_cTopAmbNoon, noonT)
    .lerp(_cTopAmbStorm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.34);

  out.cloudBaseAmbient
    .copy(_cBaseAmbGolden)
    .lerp(_cBaseAmbNoon, noonT)
    .lerp(_cBaseAmbStorm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.48);

  out.groundBounceColor
    .copy(_cGroundGolden)
    .lerp(_cGroundClear, noonT)
    .lerp(_cGroundStorm, stormBlend);

  const ceiling = THREE.MathUtils.smoothstep(overcastMix, 0.22, 0.88);
  const diffuse = ceiling * (1 - stormDarkening * 0.51);
  const greyLight = diffuse * (0.4 + 0.6 * THREE.MathUtils.smoothstep(el, -3, 20));
  out.zenithColor.lerp(diffuseGrey, greyLight * 0.82);
  out.midSkyColor.lerp(diffuseGrey, greyLight * 0.91);
  out.horizonColor.lerp(horizonGrey, greyLight * 0.9);
  out.horizonWarmColor.lerp(horizonGrey, greyLight * 0.82);
  out.cloudBaseAmbient.lerp(cloudGrey, diffuse * 0.94);
  out.cloudTopAmbient.lerp(horizonGrey, diffuse * 0.91);
  out.groundBounceColor.lerp(forestBounce, diffuse);
  const daylight = 0.086 + twilight * 0.136 + day * 0.68;
  const sunTransmission = solarDisc * (0.24 + 0.76 * airMass);
  out.sunColor.multiplyScalar(sunTransmission);
  out.zenithColor.lerp(twilightZenith, 1 - day).lerp(nightZenith, 1 - twilight);
  out.midSkyColor.lerp(twilightMid, 1 - day).lerp(nightSky, 1 - twilight);
  out.horizonColor.lerp(twilightHorizon, 1 - day).lerp(nightLimb, 1 - twilight);
  out.horizonWarmColor.lerp(twilightWarm, 1 - day).lerp(nightLimb, 1 - twilight);
  const grey = stormBlend * (1 - day);
  out.horizonWarmColor.lerp(out.midSkyColor, grey * 0.88);
  out.horizonColor.lerp(out.midSkyColor, grey * 0.68);
  out.cloudTopAmbient.multiplyScalar(daylight).lerp(nightSky, (1 - twilight) * 0.43);
  out.cloudBaseAmbient.multiplyScalar(daylight).lerp(nightBounce, (1 - twilight) * 0.38);
  out.groundBounceColor.multiplyScalar(daylight).lerp(nightBounce, (1 - twilight) * 0.62);

  const elIntensity = THREE.MathUtils.lerp(2.35, 4.05, goldenT * 0.55 + noonT * 0.45);
  out.sunLightIntensity = elIntensity * sunIntensityScale;
  out.hemiIntensity =
    THREE.MathUtils.lerp(0.76, 1.12, goldenT * 0.5 + noonT * 0.5) * hemiIntensityScale;
}

export function createSkyRadianceEval(u: AtmosphereUniforms): SkyRadianceEvalFn {
  return Fn(
    ([rayDir, includeSunDisc, includeCirrus]: [
      THREE.Node<'vec3'>,
      THREE.Node<'float'>,
      THREE.Node<'float'>,
    ]) => {
      const dir = normalize(rayDir).toConst();
      const limbElev = dir.y.add(u.uEarthHorizonDip).toConst();
      const posUp = max(limbElev, float(0.0)).toConst();

      const highAltLimb = smoothstep(float(3000.0), float(12_000.0), u.uCameraPos.y).toConst();
      const falloff = highAltLimb.mul(9.8).add(9.2);
      const horizToMid = exp(posUp.mul(falloff).negate()).oneMinus().toConst();
      const midToZenith = pow(clamp(posUp, float(0.0), float(1.0)), float(0.53)).toConst();

      const cosSun = dot(dir, u.uSunDir).toConst();
      const sunAlign = clamp(cosSun.mul(0.5).add(0.5), float(0.0), float(1.0)).toConst();
      const warmBand = pow(sunAlign, float(3.8))
        .mul(smoothstep(float(0.0), float(0.23), posUp).oneMinus())
        .mul(float(1.0).sub(u.uSkyCover.mul(0.84)))
        .toConst();

      const limbBand = smoothstep(float(0.0), float(0.062), posUp)
        .oneMinus()
        .mul(smoothstep(float(-0.07), float(0.0), limbElev))
        .mul(highAltLimb)
        .mul(float(1.0).sub(u.uSkyCover.mul(0.72)))
        .toConst();

      const lowSunMask = smoothstep(float(0.12), float(0.46), u.uSunDir.y).oneMinus().toConst();
      const antiSolar = pow(
        clamp(cosSun.negate().mul(0.5).add(0.5), float(0.0), float(1.0)),
        float(2.4),
      )
        .mul(smoothstep(float(0.0), float(0.24), posUp).oneMinus())
        .mul(lowSunMask)
        .mul(float(1.0).sub(u.uSkyCover))
        .toConst();

      const dayGlow = smoothstep(float(-0.145), float(0.05), u.uSunDir.y);
      const horizonCol = mix(u.uHorizonColor, u.uHorizonWarmColor, warmBand)
        .add(vec3(0.18, 0.38, 0.48).mul(limbBand.mul(0.14).mul(dayGlow)))
        .add(vec3(0.12, 0.05, 0.14).mul(antiSolar.mul(0.35).mul(dayGlow)))
        .toConst();

      const skyBase = mix(horizonCol, u.uMidSkyColor, horizToMid).toVar();
      skyBase.assign(mix(skyBase, u.uZenithColor, midToZenith));

      const belowFade = smoothstep(float(0.0), float(0.16), limbElev.negate()).toConst();
      const nadirTint = u.uHorizonColor.mul(0.5).add(u.uCloudBaseAmbient.mul(0.34));
      skyBase.assign(mix(skyBase, nadirTint, belowFade));

      const cosPos = max(cosSun, float(0.0)).toConst();
      const mieBroad = pow(cosPos, float(12)).mul(0.13).toConst();
      const mieTight = pow(cosPos, float(145.0))
        .mul(0.72)
        .add(pow(cosPos, float(1700)).mul(1.1))
        .toConst();
      const horizonBoost = mix(
        float(1.34),
        float(0.72),
        smoothstep(float(0.05), float(0.48), posUp),
      );
      const mieHalo = u.uSunColor
        .mul(mieBroad.add(mieTight))
        .mul(horizonBoost)
        .mul(u.uSunVisibility)
        .mul(smoothstep(float(-0.06), float(0.02), limbElev));
      skyBase.addAssign(mieHalo);

      If(
        includeCirrus
          .greaterThan(0.5)
          .and(u.uCirrusStrength.greaterThan(0.02))
          .and(dir.y.greaterThan(0.008)),
        () => {
          const altDiff = max(float(900.0), float(15_500.0).sub(u.uCameraPos.y));
          const radial = dir.y
            .mul(dir.y)
            .oneMinus()
            .mul(2 / EARTH_RADIUS_M);
          const tCirrus = altDiff
            .mul(2)
            .div(dir.y.add(sqrt(dir.y.mul(dir.y).add(altDiff.mul(radial)))));
          const point = u.uCameraPos.xz
            .add(u.uWindOffset.mul(WEATHER_WORLD_SPAN))
            .add(dir.xz.mul(tCirrus))
            .add(u.uElapsed.mul(vec2(4, 4)));
          const p = vec2(dot(point, vec2(0.78, 0.62)), dot(point, vec2(-0.62, 0.78)));
          const weather = textureLevel(u.weatherTexture, point.mul(0.0000095), float(0)).toConst();
          const iceUv = p.mul(vec2(0.000026, 0.000037)).add(weather.gb.mul(0.29));
          const drift = texture3DLevel(u.detail3DTexture, vec3(iceUv, 0.52), float(0)).toConst();
          const ribbons = vec2(iceUv.x.add(iceUv.y.mul(0.35)), iceUv.y.sub(iceUv.x.mul(0.18)))
            .mul(vec2(1.1, 3.4))
            .add(drift.gb.mul(0.092));
          const filaments = texture3DLevel(
            u.detail3DTexture,
            vec3(ribbons, 0.15),
            float(0),
          ).toConst();
          const fibers = texture3DLevel(
            u.detail3DTexture,
            vec3(ribbons.mul(vec2(1.65, 3.2)).add(filaments.ba.mul(0.135)), 0.73),
            float(0),
          ).toConst();
          const streaks = filaments.r.mul(0.38).add(fibers.r.mul(0.23)).add(drift.r.mul(0.39));
          const wisp = smoothstep(float(0.405), float(0.768), streaks).mul(
            smoothstep(float(0.17), float(0.69), weather.r),
          );
          const cirrusAlpha = wisp
            .mul(smoothstep(float(0.015), float(0.25), dir.y))
            .mul(u.uCirrusStrength)
            .mul(0.66);
          const cirrusColor = mix(
            u.uCloudTopAmbient,
            u.uSunColor,
            pow(cosPos, float(3.2)).mul(0.5).add(0.32),
          );
          skyBase.assign(mix(skyBase, cirrusColor, clamp(cirrusAlpha, float(0.0), float(0.64))));
        },
      );

      If(includeSunDisc.greaterThan(0.5), () => {
        If(u.uSunDir.y.lessThan(-0.05).and(dir.y.greaterThan(0)), () => {
          const night = smoothstep(float(-0.19), float(-0.05), u.uSunDir.y)
            .oneMinus()
            .mul(u.uSkyCover.oneMinus())
            .mul(u.uStormDarkening.oneMinus());
          const toMoon = dot(dir, vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z));
          const disc = smoothstep(float(0.999983), float(0.999995), toMoon).mul(3.8);
          const halo = pow(max(toMoon, float(0)), float(200)).mul(0.065);
          const cell = dir.xz.div(dir.y.add(1)).mul(106);
          const id = floor(cell);
          const seed = fract(vec3(id.x, id.y, id.x).mul(vec3(0.1031, 0.103, 0.0973))).toVar();
          seed.addAssign(dot(seed, seed.yzx.add(33.33)));
          const scatter = fract(seed.xxy.add(seed.yzz).mul(seed.zyx));
          const offset = fract(cell).sub(scatter.xy.mul(0.64).add(0.18));
          const star = exp(dot(offset, offset).mul(-154))
            .mul(smoothstep(float(0.984), float(1), scatter.z))
            .mul(smoothstep(float(0.02), float(0.24), dir.y));
          skyBase.addAssign(
            vec3(0.75, 0.85, 1)
              .mul(night)
              .mul(disc.add(halo).add(star.mul(0.35))),
          );
        });
        const discOuter = smoothstep(float(0.999976), float(0.999994), cosSun);
        const discCore = smoothstep(float(0.999985), float(0.999999), cosSun);
        const aboveHorizon = smoothstep(float(-0.015), float(0.015), limbElev);
        const limbDark = mix(float(0.62), float(1.0), discCore);
        const sunDiscHDR = u.uSunColor
          .mul(discOuter.mul(limbDark).mul(32.0))
          .mul(u.uSunVisibility)
          .mul(aboveHorizon);
        skyBase.addAssign(sunDiscHDR);
      });

      return skyBase;
    },
  );
}

export function createAerialPerspectiveFn(uniforms: AtmosphereUniforms): AerialPerspectiveApplyFn {
  const evalSky = createSkyRadianceEval(uniforms);

  return (surfaceColor: THREE.Node<'vec3'>, worldPos: THREE.Node<'vec3'>): THREE.Node<'vec3'> => {
    const toFrag = worldPos.sub(uniforms.uCameraPos);
    const dist = length(toFrag);
    const rayDir = toFrag.div(max(dist, float(0.001)));

    const alt = max(float(0), worldPos.y);
    const verticalSpan = max(float(1), uniforms.uCameraPos.y.sub(alt));
    const column = (scale: number) =>
      exp(alt.div(-scale))
        .mul(exp(verticalSpan.div(-scale)).oneMinus())
        .mul(scale)
        .div(verticalSpan);
    const rayleigh = column(8200).mul(vec3(0.38, 0.72, 1.42));
    const mie = column(1500).mul(1.75);
    const extinction = rayleigh
      .add(mie)
      .mul(uniforms.uAerialExtinction)
      .mul(smoothstep(float(10_000), float(65_000), dist).mul(0.67).add(1.08));
    const transmission = exp(extinction.mul(dist).negate());
    const skyDir = normalize(
      vec3(rayDir.x, max(rayDir.y, uniforms.uEarthHorizonDip.negate().sub(0.008)), rayDir.z),
    );
    const limb = evalSky(skyDir, float(0.0), float(0.0));
    const alongGround = length(toFrag.xz);
    const distanceFade = smoothstep(float(44_000), float(138_000), alongGround);
    const nearScatter = mix(uniforms.uMidSkyColor, limb, float(0.35)).mul(0.68);
    const inscatter = mix(nearScatter, limb, smoothstep(float(9_000), float(104_000), alongGround));
    return mix(inscatter, surfaceColor, transmission.mul(distanceFade.oneMinus()));
  };
}
