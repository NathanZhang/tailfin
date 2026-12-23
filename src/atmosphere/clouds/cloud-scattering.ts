import {
  dot,
  exp,
  float,
  Fn,
  If,
  int,
  Loop,
  max,
  min,
  mix,
  sqrt,
  smoothstep,
  texture3DLevel,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import {
  BILLOW_WEIGHT,
  CLOUD_DETAIL_CUTOFF,
  LOCAL_SUN_OFFSET_M,
  PLUME_WEIGHT,
  type AtmosphereUniforms,
} from '../atmosphere-uniforms';
import { BILLOW_SPAN, PLUME_SPAN } from './cloud-motion';
import { evalHG } from './cloud-density-shader';
import type { CloudVolume } from './cloud-volume';

type Position = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;
type Field = THREE.Node<'vec4'>;

const rotate = (p: Position) =>
  vec3(dot(p, vec3(0.8, 0, -0.6)), dot(p, vec3(0.36, 0.8, 0.48)), dot(p, vec3(0.48, -0.6, 0.64)));

export function stormMoisture(u: AtmosphereUniforms, p: Position, distance: Scalar) {
  const cell = texture3DLevel(
    u.noise3DTexture,
    p.mul(1 / 560).add(u.uCloudEddy.xyz.mul(3)),
    float(0),
  ).toConst();
  const midDet = texture3DLevel(
    u.detail3DTexture,
    p.mul(1 / 125).add(u.uCloudEddy.xyz.mul(8)),
    float(0),
  ).toConst();
  const macroShaft = smoothstep(
    float(0.24),
    float(0.76),
    cell.r.mul(0.64).add(cell.g.mul(0.36)),
  ).toConst();
  const midRoll = midDet.r.mul(0.56).add(midDet.g.mul(0.28)).add(midDet.a.mul(0.16)).toConst();
  const wall = smoothstep(float(0.44), float(0.66), macroShaft.mul(0.48).add(midRoll.mul(0.52)));
  const d = distance.sub(u.uImcNearStart);
  const gate = smoothstep(float(0), float(10.5), d);
  const core = smoothstep(float(92), float(175), d).mul(0.92);
  const sigma = mix(float(0.0035), float(0.108), max(wall, core).mul(gate))
    .mul(gate)
    .mul(u.uImcCoreStrength);
  return { sigma, macroShaft, midRoll, midDet };
}

export function createAircraftCloudMask(u: AtmosphereUniforms, volume: CloudVolume) {
  const { moisture } = createCloudOptics(u, volume);
  return Fn(([rd, distance, opacity]: [Position, Scalar, Scalar]) => {
    const tau = float(0).toVar();
    const storm = u.uImcCoreStrength.greaterThan(0.05);
    const near = storm.select(u.uImcNearStart, float(3.6));
    const span = max(float(0), distance.sub(near));
    const inLayer = u.uCameraPos.y
      .add(distance)
      .greaterThan(u.uCloudBase.sub(360))
      .and(u.uCameraPos.y.sub(distance).lessThan(u.uCloudTop.add(160)));
    If(span.greaterThan(0).and(opacity.greaterThan(0.001)).and(inLayer.or(storm)), () => {
      const taps = int(
        min(float(8), span.mul(storm.select(float(0.083), float(0.053))).add(1)),
      ).toConst();
      const stride = span.div(float(taps)).toConst();
      Loop({ start: int(0), end: taps }, ({ i }) => {
        const d = near.add(stride.mul(float(i).add(0.5))).toConst();
        const p = volume.advect(volume.toWeather(u.uCameraPos.add(rd.mul(d))).toConst()).toConst();
        If(storm, () => {
          tau.addAssign(stormMoisture(u, p, d).sigma.mul(stride));
        }).Else(() => {
          const field = volume.sampleField(p, float(0)).toConst();
          If(field.r.greaterThanEqual(CLOUD_DETAIL_CUTOFF), () => {
            tau.addAssign(moisture(p, stride.mul(0.3), field).mul(stride).mul(u.uCloudSigma));
          });
        });
      });
      If(storm.not(), () => {
        tau.addAssign(
          u.uLocalInCloud
            .mul(u.uLocalInCloud)
            .mul(0.0056)
            .mul(min(span, float(106))),
        );
      });
    });
    return min(
      float(1),
      exp(tau.negate())
        .oneMinus()
        .div(max(float(0.001), opacity)),
    );
  });
}

export function createCloudOptics(u: AtmosphereUniforms, volume: CloudVolume) {
  const detail = (uvw: Position) => texture3DLevel(u.detail3DTexture, uvw, float(0)).toConst();
  const shapeScale = (field: Field) => {
    const layer = smoothstep(float(0.15), float(0.85), u.uOvercastMix).toConst();
    const anvil = u.uStormDarkening.mul(0.12).mul(smoothstep(float(0.73), float(0.94), field.b));
    return vec3(float(1).sub(layer.mul(0.12)), float(1).add(layer.mul(0.52)).add(anvil), 1);
  };
  const moisture = Fn(([p, lod, field]: [Position, Scalar, Field]) => {
    const flow = p.mul(shapeScale(field)).toConst();
    const large = detail(flow.mul(1 / BILLOW_SPAN).add(u.uCloudEddy.xyz));
    const plume = rotate(flow)
      .mul(1 / PLUME_SPAN)
      .add(u.uCloudEddy.xyz.mul(2))
      .add(large.gba.sub(0.5).mul(u.uCloudEddy.w));
    const medium = detail(plume);
    const humidity = field.r
      .sub(0.5)
      .add(large.r.sub(0.5).mul(BILLOW_WEIGHT))
      .add(
        medium.r
          .sub(0.5)
          .mul(PLUME_WEIGHT)
          .mul(smoothstep(float(23), float(94), lod).oneMinus()),
      )
      .toVar();
    If(lod.lessThan(34).and(humidity.greaterThan(-0.092)).and(humidity.lessThan(0.275)), () => {
      const fine = detail(
        flow.zxy
          .mul(1 / 269)
          .add(u.uCloudEddy.zxy.mul(4))
          .add(medium.gba.sub(0.5).mul(0.168)),
      );
      const weight = smoothstep(float(6), float(34), lod).oneMinus();
      humidity.addAssign(fine.r.sub(0.5).mul(0.131).mul(weight));
      If(lod.lessThan(11), () => {
        const spray = detail(
          rotate(flow.yzx)
            .mul(1 / 78)
            .add(u.uCloudEddy.yzx.mul(7))
            .add(fine.gba.sub(0.5).mul(0.202)),
        );
        const tiny = smoothstep(float(2), float(11), lod).oneMinus();
        humidity.addAssign(spray.r.sub(0.5).mul(0.055).mul(tiny));
      });
    });
    const softness = smoothstep(float(12), float(87), lod).mul(0.054);
    const edge = smoothstep(float(-0.004).sub(softness), float(0.172).add(softness), humidity);
    const fade = smoothstep(float(0.0), float(0.045), field.b).mul(
      smoothstep(float(0.93), float(1.0), field.b).oneMinus(),
    );
    return edge.mul(fade).mul(u.uCloudDensityMult);
  });

  const localLight = Fn(([p, blend, density, field]: [Position, Scalar, Scalar, Field]) => {
    const broad = volume.sampleLight(p, blend).toConst();
    const sun = p.add(u.uLightDir.mul(LOCAL_SUN_OFFSET_M)).toConst();
    const margin = broad.a.sub(0.5);
    const eddy = detail(
      sun
        .mul(shapeScale(field))
        .mul(1 / BILLOW_SPAN)
        .add(u.uCloudEddy.xyz),
    );
    const slope = margin.add(eddy.r.sub(0.5).mul(BILLOW_WEIGHT));
    const filtered = smoothstep(float(-0.046), float(0.209), slope).mul(u.uCloudDensityMult);
    const optical = density.mul(17).add(filtered.mul(79)).mul(u.uCloudSigma).toConst();
    const square = broad.r.mul(broad.r);
    const beam = square.mul(square).mul(square);
    const multiple = broad.r.mul(exp(optical.mul(-0.34)));
    return vec4(
      beam.mul(exp(optical.mul(-1.32))),
      multiple,
      broad.g.mul(exp(density.mul(-10))),
      broad.b,
    );
  });

  return { moisture, localLight };
}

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
  const skyView = light.b.mul(0.91).add(0.09).toConst();
  const core = smoothstep(float(0.001), float(0.014), density);
  const above = height.mul(0.47).add(skyView.mul(0.53));
  const sunEnergy = phase.r
    .mul(light.r)
    .mul(core.mul(0.3).add(0.91))
    .add(phase.g.mul(light.g).mul(above.mul(0.48).add(0.52)))
    .add(phase.b.mul(sqrt(light.g)).mul(above).mul(0.72));
  const lowLight = smoothstep(float(-0.035), float(0.18), u.uLightDir.y).oneMinus();
  const tint = mix(vec3(0.53, 0.29, 0.13), vec3(1.35, 1.24, 0.96), field.b);
  const scatter = directSun
    .mul(sunEnergy)
    .mul(skyView.mul(0.27).add(0.73))
    .mul(tower.oneMinus())
    .mul(mix(vec3(1.0), tint, lowLight));
  const sky = mix(u.uCloudBaseAmbient, u.uCloudTopAmbient, height);
  const coolBase = smoothstep(float(0.02), float(0.32), field.b);
  const diffuse = u.uSkyCover.mul(coolBase.mul(0.19).add(0.024)).mul(skyView.mul(-0.28).add(1));
  const ambient = sky.mul(skyView.mul(0.41).add(0.087).add(diffuse)).mul(tower.oneMinus());
  const ground = u.uGroundBounceColor
    .mul(field.g.oneMinus())
    .mul(light.a.mul(0.74).add(0.26))
    .mul(u.uStormDarkening.mul(0.7).oneMinus())
    .mul(0.25);
  return scatter.add(ambient).add(ground);
}

export function cloudIndirect(
  u: AtmosphereUniforms,
  volume: CloudVolume,
  world: Position,
  direct: Position,
) {
  const p = volume.advect(volume.toWeather(world).toConst()).toConst();
  const cache = volume.sampleDiffuse(p, volume.cascadeWeight(p)).toConst();
  const sky = u.uCloudTopAmbient.mul(cache.b).mul(0.082);
  const ground = u.uGroundBounceColor.mul(cache.a).mul(0.137);
  const bounced = direct.mul(cache.r.mul(0.26).add(cache.g.mul(0.39)));
  return bounced.add(sky).add(ground).mul(u.uStormDarkening.mul(0.56).oneMinus());
}
