import type * as THREE from 'three/webgpu';
import { Fn, If, Loop, float, mix, screenSize, screenUV, smoothstep, vec2 } from 'three/tsl';

export function defocus(
  camera: THREE.PerspectiveCamera,
  fStop: number | undefined,
  limits: THREE.Vector2,
) {
  if (!fStop || fStop <= 0) return limits.setScalar(0);
  const f = camera.getFocalLength() / 1000;
  const { focus, near, far } = camera;
  if (focus <= f) return limits.setScalar(0);
  const infinity = (500 * f * f) / (fStop * (focus - f) * camera.getFilmHeight());
  return limits.set(infinity * (1 - focus / near), infinity * (1 - focus / far));
}

export function farField(
  sharp: THREE.Node<'vec3'>,
  display: THREE.TextureNode,
  depth: THREE.TextureNode,
  background: THREE.Node<'float'>,
  limits: THREE.Node<'vec2'>,
) {
  return Fn(() => {
    const result = sharp.toVar();
    const radiusAt = (uv: THREE.Node<'vec2'>) =>
      mix(limits.x, limits.y, depth.sample(uv).level(float(0)).r).mul(screenSize.y);
    If(limits.y.greaterThan(0), () => {
      const radius = radiusAt(screenUV).min(12).mul(background).toVar();
      If(radius.greaterThan(0.57), () => {
        const axis = vec2(1, 0).toVar();
        const sum = sharp.toVar();
        const weight = float(1).toVar();
        const count = 20;
        Loop(count, ({ i }) => {
          const d = float(i).add(0.5).div(count).sqrt().mul(radius);
          const uv = screenUV.add(axis.mul(d).div(screenSize)).toVar();
          const valid = smoothstep(d.mul(0.43), d, radiusAt(uv));
          sum.addAssign(display.sample(uv).level(float(0)).rgb.mul(valid));
          weight.addAssign(valid);
          axis.assign(
            vec2(
              axis.x.mul(-0.737369).sub(axis.y.mul(0.67549)),
              axis.x.mul(0.67549).sub(axis.y.mul(0.737369)),
            ),
          );
        });
        result.assign(mix(sharp, sum.div(weight), smoothstep(0.57, 1.96, radius)));
      });
    });
    return result;
  })();
}
