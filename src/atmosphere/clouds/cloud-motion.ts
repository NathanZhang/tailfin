import { clamp, cos, dot, float, sin, vec3 } from 'three/tsl';
import { MathUtils, type Node, type Vector4 } from 'three/webgpu';
import type { WeatherStyle } from '@/contracts';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';

export const BILLOW_SPAN = 2970;
export const PLUME_SPAN = 946;

const SHAPE_RATE = 1 / 4;
const EROSION_RATE = 1 / 6;

export function setCloudMotion(u: AtmosphereUniforms, style: WeatherStyle, seconds: number) {
  const deck = MathUtils.smoothstep(style.overcastMix, 0.25, 0.9);
  const convection = MathUtils.smoothstep(style.stormDarkening, 0.22, 0.58);
  const shapeTime = seconds * SHAPE_RATE;
  const lift = MathUtils.lerp(129 + 94 * convection, 24, deck);
  const shear = Math.sin(shapeTime * 0.024) * (9 + deck * 2.5);
  u.uCloudFlow.value.set(
    shear * style.windSpeedX,
    -lift * Math.sin(shapeTime * 0.033),
    shear * style.windSpeedZ,
    lift * Math.sin(shapeTime * 0.047) * 0.68,
  );

  const detailTime = seconds * EROSION_RATE;
  const scroll = detailTime / BILLOW_SPAN;
  const rise = MathUtils.lerp(3.9 + 3.6 * convection, 0.55, deck);
  u.uCloudEddy.value.set(
    (scroll * style.windSpeedX * 0.127) % 1,
    (-scroll * rise) % 1,
    (scroll * style.windSpeedZ * 0.068) % 1,
    0.13 + Math.sin(detailTime * 0.091) * (0.024 + convection * 0.017),
  );
}

const ROLL = [0.00113, -0.00074, 0.00079] as const;
const CELL = [-0.00067, 0.00039, 0.00141] as const;

export function cloudDisplacement(u: AtmosphereUniforms, p: Node<'vec3'>, flow: Node<'vec4'>) {
  const h = clamp(
    p.y.sub(u.uCloudBase).div(u.uCloudTop.sub(u.uCloudBase)),
    float(0),
    float(1),
  ).toConst();
  const shear = h.mul(h);
  const roll = sin(dot(p, vec3(...ROLL))).toConst();
  const cell = cos(dot(p, vec3(...CELL))).toConst();
  const tilt = flow.w.mul(h).mul(0.46);
  const lift = flow.y.mul(cell.mul(0.54).add(0.62)).add(flow.w.mul(roll));
  return vec3(
    flow.x.mul(shear).add(tilt.mul(roll)),
    lift.mul(4).mul(h).mul(h.oneMinus()),
    flow.z.mul(shear).sub(tilt.mul(cell)),
  );
}

export function advectCloudSample(
  x: number,
  y: number,
  z: number,
  h: number,
  flow: Vector4,
): readonly [number, number, number] {
  const roll = Math.sin(x * ROLL[0] + y * ROLL[1] + z * ROLL[2]);
  const cell = Math.cos(x * CELL[0] + y * CELL[1] + z * CELL[2]);
  const tilt = flow.w * h * 0.46;
  const lift = flow.y * (cell * 0.54 + 0.62) + flow.w * roll;
  return [
    x + flow.x * h * h + tilt * roll,
    y + lift * 4 * h * (1 - h),
    z + flow.z * h * h - tilt * cell,
  ];
}
