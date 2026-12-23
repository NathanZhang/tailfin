import { dot, float, isBackgroundDepth, length, log2, min, vec4 } from 'three/tsl';
import type * as THREE from 'three/webgpu';
import {
  EARTH_CURVATURE_FACTOR,
  MAX_CLOUD_DIST,
  type AtmosphereUniforms,
} from '../atmosphere-uniforms';

export function cloudDepth(
  u: AtmosphereUniforms,
  depth: THREE.Node<'float'>,
  view: THREE.Node<'vec3'>,
) {
  const delta = u.uCamWorld.mul(vec4(view, 0)).xyz.toConst();
  const offset = delta.add(u.uCameraPos.sub(u.uAirframe.xyz)).toConst();
  const sky = isBackgroundDepth(depth).toConst();
  const airframe = dot(offset, offset).lessThan(u.uAirframe.w).and(sky.not()).toConst();
  const unbounded = sky.or(airframe).toConst();
  const end = unbounded
    .select(float(MAX_CLOUD_DIST), min(length(view), float(MAX_CLOUD_DIST)))
    .toConst();

  const height = u.uCameraPos.y
    .add(delta.y)
    .add(dot(delta.xz, delta.xz).mul(EARTH_CURVATURE_FACTOR));
  const beyond = height.lessThan(u.uCloudBase.sub(360)).and(delta.y.lessThan(0));
  const logDepth = log2(beyond.select(float(MAX_CLOUD_DIST), end).add(1)).toConst();
  return { airframe, end, unbounded, logDepth };
}
