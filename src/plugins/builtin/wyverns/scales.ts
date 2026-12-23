import { Vector3, MathUtils, Mesh, MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import {
  dot,
  fract,
  materialColor,
  normalLocal,
  normalView,
  normalWorld,
  normalize,
  positionLocal,
  positionViewDirection,
  positionWorld,
  saturation,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { Vehicle, VehicleContext, VehiclePose } from '@/plugins/sdk';
import { dressSurfaces, paintedColor, reflection, surface } from '@/plugins/sdk/surface';
import { ADULT_SCALE } from './proportions';
import type { liveries } from './liveries';

type Pigment = readonly [number, number, number];
const pigments = {
  cinder: { Hide: [1, 1, 1], Osteoderms: [1, 1, 1], Sail: [0.94, 0.625, 0.86] },
  rime: { Hide: [1.38, 2.64, 3.98], Osteoderms: [1.67, 3.08, 4.5], Sail: [0.89, 2.26, 3.34] },
  verdigris: { Hide: [0.55, 1.91, 1.19], Osteoderms: [0.64, 1.58, 1.44], Sail: [1.82, 1.94, 0.68] },
} as const satisfies Record<
  (typeof liveries)[number]['id'],
  Record<'Hide' | 'Osteoderms' | 'Sail', Pigment>
>;

const hideGain = 1.12;

export const bindLivery: NonNullable<Vehicle['bindLivery']> = (exterior, bag, preview) => {
  const parts = (['Hide', 'Osteoderms', 'Sail'] as const).map((name) => {
    const mesh = exterior.getObjectByName(name);
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardNodeMaterial))
      throw new Error('Missing pigment surface ' + name);
    const source = mesh.material;
    const material = preview ? bag.track(source.clone()) : source;
    if (preview) {
      material.setupLightingModel = source.setupLightingModel;
      mesh.material = material;
    }
    return { name, color: material.color, gain: name === 'Sail' ? 1 : hideGain };
  });
  return (id) => {
    if (!Object.hasOwn(pigments, id)) throw new Error('Unknown pigment ' + id);
    const recipe = pigments[id as keyof typeof pigments];
    for (const { name, color, gain } of parts) {
      const [r, g, b] = recipe[name];
      color.setRGB(r, g, b).multiplyScalar(gain);
    }
  };
};

function fabric() {
  const beat = uniform(0),
    time = uniform(0),
    effort = uniform(0);
  const panel = fract(uv().mul(2)).sub(0.018).div(0.964).clamp();
  const across = panel.x;
  const span = panel.y.oneMinus();
  const soft = sin(across.mul(Math.PI))
    .max(0)
    .mul(smoothstep(0, 0.42, span));
  const ripple = sin(time.mul(14.2).sub(span.mul(23)).add(positionLocal.x.mul(1.56)));
  const wave = sin(time.mul(8.1).sub(span.mul(13.2)).sub(positionLocal.y.mul(0.76)));
  const load = sin(beat.sub(span.mul(1.52))).mul(effort);
  const edge = ripple
    .mul(0.066)
    .add(wave.mul(0.091))
    .mul(smoothstep(0.62, 1, span));
  const lift = load.mul(0.141).add(wave.mul(0.028)).add(edge).mul(soft);
  return {
    displacement: normalLocal.normalize().mul(lift),
    thickness: soft.mul(smoothstep(0.92, 0.99, span).oneMinus()).clamp(),
    animate(frame: VehiclePose) {
      beat.value = frame.cycle?.phaseRad ?? 0;
      effort.value = frame.cycle?.intensity ?? 0;
      time.value = frame.elapsed;
    },
  };
}

export function dress({ model, lighting, reflectSky }: VehicleContext) {
  const flame = uniform(new Vector3()),
    heat = uniform(0);
  const film = fabric();
  const sun = uniform(new Vector3(0, 1, 0));
  const fill = smoothstep(-0.086, 0.119, sun.y).mul(
    smoothstep(0.26, 0.84, sun.y).mul(-0.59).add(1),
  );
  dressSurfaces(model.scene, (source, transfer) => {
    const sail = source.name === 'Sail';
    const eye = source.name === 'Iris';
    const tissue = sail ? saturation(paintedColor.rgb, 0.38) : paintedColor.rgb;
    const pigment = tissue.mul(materialColor.rgb);
    function transmit(towardsLight: Node<'vec3'>) {
      const incidence = dot(normalView, towardsLight);
      const back = incidence.negate().add(0.136).mul(0.88).clamp();
      const forward = dot(positionViewDirection, towardsLight).negate().clamp().pow(5);
      const amount = back.mul(film.thickness).mul(forward.mul(0.88).add(0.24));
      return pigment
        .max(0)
        .sqrt()
        .mul(vec3(0.091, 0.072, 0.085))
        .mul(amount);
    }
    const skin = ['Hide', 'Osteoderms', 'Horn'].includes(source.name);
    const returnTint = sail
      ? vec3(3.46, 3.15, 2.67).mul(film.thickness.mul(0.35).add(0.81))
      : skin
        ? vec3(3.04, 2.84, 2.43)
        : vec3(3.32, 2.93, 2.11);
    const material = surface(source, {
      scatter: sail ? transmit : undefined,
      transfer,
      sky: skin ? 2.93 : sail ? 2.6 : 1,
      skyFill: eye ? undefined : returnTint.mul(fill),
    });
    if (skin) material.color = source.color.clone().multiplyScalar(hideGain);
    if (sail) {
      material.colorNode = pigment;
      material.positionNode = positionLocal.add(film.displacement);
      const back = smoothstep(-0.135, 0.038, dot(normalWorld, sun)).oneMinus();
      material.receivedShadowPositionNode = positionWorld.sub(normalWorld.mul(back.mul(0.117)));
    }

    const offset = flame.sub(positionWorld);
    const incidence = dot(normalWorld, normalize(offset)).clamp();
    const energy = incidence
      .mul(0.868)
      .add(0.132)
      .mul(heat)
      .div(
        offset
          .dot(offset)
          .mul(0.257 / (ADULT_SCALE * ADULT_SCALE))
          .add(0.83),
      );
    const absorption = pigment.max(0.0001).sqrt().mul(1.61).add(0.149).min(1.0);
    const ember = vec3(1.29, 0.214, 0.032).mul(absorption).mul(energy);
    if (eye) {
      const catchlight = reflection(reflectSky, [0.048, 0.045, 0.042]);
      material.emissiveNode = ember.mul(0.43).add(catchlight);
    } else material.emissiveNode = ember;
    return material;
  });
  return {
    animate(frame: VehiclePose) {
      film.animate(frame);
      const el = MathUtils.degToRad(lighting.sunElevation),
        az = MathUtils.degToRad(lighting.sunAzimuth);
      sun.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
    },
    light(mouth: Vector3, power: number) {
      flame.value.copy(mouth);
      heat.value = power;
    },
  };
}
