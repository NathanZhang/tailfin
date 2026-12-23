import {
  clamp,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  int,
  Loop,
  max,
  min,
  mix,
  pow,
  smoothstep,
  textureLevel,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';
import type { CloudVolume } from './cloud-volume';

type Position = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;

export function createCloudShafts(u: AtmosphereUniforms, volume: CloudVolume) {
  const rain = Fn(([p]: [Position]) => {
    const amount = float(0).toVar();
    const depth = u.uCloudTop.sub(u.uCloudBase);
    const source = u.uCloudBase.add(depth.mul(0.28)).toConst();
    const drop = source.sub(p.y);
    If(u.uRainColumn.greaterThan(0.01).and(drop.greaterThan(0)), () => {
      const projected = p.xz.add(vec2(0.39, -0.26).mul(drop)).toConst();
      const pos = vec3(projected.x, source, projected.y).toConst();
      const sourceWater = volume.sampleField(volume.advect(pos), volume.cascadeWeight(pos)).a;
      const shear = vec2(dot(projected, vec2(0.68, -0.47)), dot(projected, vec2(0.56, 0.83)));
      const streaks = textureLevel(u.weatherTexture, shear.mul(vec2(0.00013, 0.00038)), float(0));
      const veil = smoothstep(float(0.27), float(0.94), sourceWater)
        .mul(smoothstep(float(0), depth.mul(0.14), drop))
        .mul(smoothstep(float(0.16), float(0.78), streaks.r.mul(0.61).add(streaks.g.mul(0.39))));
      amount.assign(veil.mul(u.uRainColumn));
    });
    return amount;
  });

  return Fn(([rd, start, end, phase]: [Position, Scalar, Scalar, Scalar]) => {
    const result = vec4(0, 0, 0, 1).toVar();
    const span = end.sub(start).toConst();
    If(
      span.greaterThan(240).and(u.uSunDir.y.greaterThan(-0.07).or(u.uRainColumn.greaterThan(0))),
      () => {
        const wet = u.uRainColumn.greaterThan(0.01);
        const taps = int(
          min(
            wet.select(float(14), float(7)),
            span.mul(0.0011).add(wet.select(float(4), float(3))),
          ),
        );
        const step = span.div(float(taps)).toConst();
        const mu = max(float(0), dot(rd, u.uSunDir)).toConst();
        const mie = pow(mu, float(7))
          .mul(1.34)
          .add(pow(mu, float(34)).mul(3.08))
          .add(0.19);
        const amber = u.uSunColor.mul(mie).toConst();
        const haze = u.uMidSkyColor.mul(0.52).add(u.uHorizonColor.mul(0.08)).toConst();
        const rainColor = u.uCloudBaseAmbient
          .mul(0.72)
          .add(u.uCloudTopAmbient.mul(0.22))
          .add(vec3(0.39, 0.54, 0.88).mul(u.uLightningIntensity))
          .toConst();
        const light = vec3(0).toVar();
        const trans = float(1).toVar();
        Loop({ start: int(0), end: taps }, ({ i }) => {
          const dither = fract(phase.add(float(i).mul(0.75487767)));
          const dist = start.add(float(i).add(dither).mul(step));
          const p = volume.toWeather(u.uCameraPos.add(rd.mul(dist))).toConst();
          const visibility = volume.sunlight(p).toConst();
          const rainLoad = rain(p).mul(0.000175).toConst();
          const air = exp(max(float(0), p.y).mul(-1 / 4900))
            .mul(u.uAerialExtinction)
            .mul(1.13);
          const sigma = air.add(rainLoad).toConst();
          const t = exp(sigma.mul(step).negate()).toConst();
          const wetWeight = clamp(rainLoad.div(max(float(1e-8), sigma)), float(0), float(1));
          const scattered = mix(haze, rainColor, wetWeight).add(amber.mul(visibility));
          light.addAssign(scattered.mul(trans).mul(t.oneMinus()));
          trans.mulAssign(t);
        });
        result.assign(vec4(light, trans));
      },
    );
    return result;
  });
}
