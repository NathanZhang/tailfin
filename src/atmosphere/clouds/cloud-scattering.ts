import {
  clamp,
  dot,
  exp,
  float,
  Fn,
  If,
  length,
  Loop,
  min,
  mix,
  pow,
  smoothstep,
  texture3DLevel,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';
import { evalHG } from './cloud-density-shader';
import type { CloudVolume } from './cloud-volume';

type Position = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;
type Field = THREE.Node<'vec4'>;

const rotate = (p: Position) =>
  vec3(dot(p, vec3(0.8, 0, -0.6)), dot(p, vec3(0.36, 0.8, 0.48)), dot(p, vec3(0.48, -0.6, 0.64)));

export function createCloudOptics(u: AtmosphereUniforms, volume: CloudVolume) {
  const detail = (uvw: Position) => texture3DLevel(u.detail3DTexture, uvw, float(0)).toConst();
  const moisture = Fn(([p, lod, field]: [Position, Scalar, Field]) => {
    const layer = smoothstep(float(0.18), float(0.85), u.uOvercastMix).toConst();
    const anvil = u.uStormDarkening.mul(0.12).mul(smoothstep(float(0.73), float(0.94), field.b));
    const scale = vec3(float(1).sub(layer.mul(0.12)), float(1).add(layer.mul(0.52)).add(anvil), 1);
    const flow = p.mul(scale).toConst();
    const large = detail(flow.mul(1 / 2970));
    const plume = rotate(flow)
      .mul(1 / 946)
      .add(large.gba.sub(0.5).mul(0.13));
    const medium = detail(plume);
    const humidity = field.r
      .sub(0.5)
      .add(large.r.sub(0.5).mul(0.455))
      .add(medium.r.sub(0.5).mul(0.237))
      .toVar();
    If(lod.lessThan(76).and(humidity.greaterThan(-0.16)).and(humidity.lessThan(0.42)), () => {
      const fine = detail(flow.zxy.mul(1 / 269).add(medium.gba.sub(0.5).mul(0.168)));
      const weight = smoothstep(float(16), float(76), lod).oneMinus();
      humidity.addAssign(fine.r.sub(0.5).mul(0.138).mul(weight));
      If(lod.lessThan(23), () => {
        const spray = detail(
          rotate(flow.yzx)
            .mul(1 / 78)
            .add(fine.gba.sub(0.5).mul(0.202)),
        );
        const tiny = smoothstep(float(5), float(23), lod).oneMinus();
        humidity.addAssign(spray.r.sub(0.5).mul(0.076).mul(tiny));
      });
    });
    const edge = smoothstep(float(-0.004), float(0.164), humidity);
    const fade = smoothstep(float(0.0), float(0.045), field.b).mul(
      smoothstep(float(0.93), float(1.0), field.b).oneMinus(),
    );
    return edge.mul(fade).mul(u.uCloudDensityMult);
  });

  const localLight = Fn(
    ([p, blend, lod, jitter, density, field]: [
      Position,
      Scalar,
      Scalar,
      Scalar,
      Scalar,
      Field,
    ]) => {
      const broad = volume.sampleLight(p, blend).toConst();
      const optical = float(0).toVar();
      const vertical = float(0).toVar();
      If(u.uLightDir.y.greaterThan(-0.069), () => {
        const start = jitter.sub(0.5);
        const nearSun = p.add(u.uLightDir.mul(start.mul(16).add(26))).toConst();
        const farSun = p.add(u.uLightDir.mul(start.mul(70).add(106))).toConst();
        const farField = volume.sampleField(farSun, blend).toConst();
        // The short solar segment is well within one 160 m voxel. Reuse the
        // endpoints for its large-scale gradient and resolve the finer eddies.
        const nearField = mix(field, farField, float(0.245)).toConst();
        const nearDensity = moisture(nearSun, lod, nearField).toConst();
        const farDensity = farField.a.mul(u.uCloudDensityMult);
        optical.assign(
          density.mul(6).add(nearDensity.mul(62)).add(farDensity.mul(112)).mul(u.uCloudSigma),
        );
        const above = p.add(vec3(0, start.mul(34).add(64), 0)).toConst();
        // Skylight integrates a broad hemisphere. Use the filtered moisture
        // envelope here and keep sub-voxel erosion for the narrow solar lobe.
        const sky = volume.sampleField(above, blend).a.mul(u.uCloudDensityMult);
        vertical.assign(sky.mul(19).mul(u.uCloudSigma));
      });
      return broad.mul(
        exp(vec4(optical.mul(-1.38), optical.mul(-0.39), vertical.negate(), optical.mul(-0.093))),
      );
    },
  );

  // A close external view spans only tens of metres. Sample the same density
  // field as the cloud march, stopping at the emitter instead of the terrain.
  const cloudTransmission = Fn(([to]: [Position]) => {
    const opticalDepth = float(0).toVar();
    If(u.uCloudsEnabled.greaterThan(0.5), () => {
      const step = to.sub(u.uCameraPos).div(3).toConst();
      Loop(3, ({ i }) => {
        const point = u.uCameraPos.add(step.mul(float(i).add(0.5)));
        const parcel = volume.toWeather(point).toConst();
        const field = volume.sampleField(parcel, volume.cascadeWeight(parcel)).toConst();
        opticalDepth.addAssign(moisture(parcel, float(0), field));
      });
      opticalDepth.mulAssign(length(step).mul(u.uCloudSigma));
    });
    return exp(opticalDepth.negate());
  });

  return { moisture, localLight, cloudTransmission };
}

// The first scattering order retains the forward peak. Higher orders are
// broader and sample progressively longer shadow paths through the bank.
export function cloudPhase(cosTheta: Scalar) {
  const forward = min(evalHG(cosTheta, float(0.83)), float(4.85));
  const single = forward
    .mul(0.38)
    .add(evalHG(cosTheta, float(0.44)).mul(0.36))
    .add(evalHG(cosTheta, float(-0.33)).mul(0.26))
    .mul(17.7);
  const second = mix(float(0.079577), evalHG(cosTheta, float(0.3)), float(0.61)).mul(5.95);
  return vec3(single, second, float(0.216)).toConst();
}

export function cloudRadiance(
  u: AtmosphereUniforms,
  phase: Position,
  light: Field,
  field: Field,
  directSun: Position,
  density: Scalar,
) {
  const tower = u.uStormDarkening.mul(
    smoothstep(float(0.15), float(0.83), field.b).mul(-0.55).add(0.63),
  );
  const height = smoothstep(float(0.02), float(0.92), field.g);
  const skyView = light.b.mul(0.85).add(0.15).toConst();
  const core = smoothstep(float(0.001), float(0.014), density);
  const above = height.mul(0.47).add(skyView.mul(0.53));
  const sunEnergy = phase.r
    .mul(light.r)
    .mul(core.mul(0.3).add(0.91))
    .add(phase.g.mul(light.g).mul(above.mul(0.48).add(0.52)))
    .add(phase.b.mul(light.a).mul(above));
  const lowLight = smoothstep(float(-0.035), float(0.18), u.uLightDir.y).oneMinus();
  const tint = mix(vec3(0.53, 0.29, 0.13), vec3(1.35, 1.24, 0.96), field.b);
  const scatter = directSun
    .mul(sunEnergy)
    .mul(tower.oneMinus())
    .mul(mix(vec3(1.0), tint, lowLight));
  const sky = mix(u.uCloudBaseAmbient, u.uCloudTopAmbient, height);
  const coolBase = smoothstep(float(0.02), float(0.32), field.b);
  const diffuse = u.uSkyCover.mul(coolBase.mul(0.23).add(0.047)).mul(skyView.mul(-0.28).add(1));
  const ambient = sky.mul(skyView.mul(0.435).add(0.113).add(diffuse)).mul(tower.oneMinus());
  const ground = u.uGroundBounceColor
    .mul(pow(clamp(field.g.oneMinus(), float(0), float(1)), float(2)))
    .mul(u.uStormDarkening.mul(0.7).oneMinus())
    .mul(0.205);
  return scatter.add(ambient).add(ground);
}
