import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  float,
  If,
  max,
  mix,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import { createCappedHdrRenderTarget } from '@engine/three/ThreeWebGPUViewport';

type Light = THREE.Node<'vec3'>;
export type HarborSample = (
  sky: Light,
  location: Light,
  normal: Light,
  shore: THREE.Node<'float'>,
) => Light;

export function createCityReflections() {
  const map = createCappedHdrRenderTarget(896, 504, 896);
  map.texture.name = 'Waterfront radiance';
  const eye = new THREE.PerspectiveCamera();
  const matrix = uniform(new THREE.Matrix4());
  const active = uniform(0);
  let last = -Infinity;
  let initialized = false;
  const sample: HarborSample = (sky, wp, n, shore) => {
    const light = sky.toVar();
    If(active.greaterThan(0.5).and(wp.y.lessThan(24)), () => {
      const ripple = n.xz.mul(clamp(shore.mul(1.4), float(30), float(250)));
      const q = matrix.mul(vec4(wp.x.add(ripple.x), 0, wp.z.add(ripple.y), 1));
      const ndc = q.xy.div(max(q.w, float(0.01))).toVar();
      const edge = abs(ndc);
      const fade = smoothstep(float(0.87), float(0.995), max(edge.x, edge.y))
        .oneMinus()
        .mul(smoothstep(float(5), float(24), wp.y).oneMinus());
      const sight = texture(map.texture, ndc.mul(vec2(0.5, -0.5)).add(0.5))
        .level(float(0))
        .toVar();
      const bounced = sky.mul(sight.a.oneMinus()).add(sight.rgb);
      light.assign(mix(sky, bounced, fade));
    });
    return light;
  };
  function render(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    elapsed: number,
    enabled: boolean,
  ) {
    const visible =
      enabled && scene.visible && scene.children.length > 0 && camera.position.y < 9600;
    active.value = visible ? 1 : 0;
    if (initialized && !visible) {
      last = -Infinity;
      return;
    }
    if (
      initialized &&
      Math.abs(elapsed - last) < 1 / 24 &&
      Math.abs(eye.fov - camera.fov) < 0.5 &&
      Math.abs(eye.aspect - camera.aspect) < 0.01
    )
      return;
    const state = THREE.RendererUtils.resetRendererState(
      renderer,
      THREE.RendererUtils.saveRendererState(renderer),
    );
    try {
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(map);
      if (!visible) renderer.clear();
      else {
        const q = camera.quaternion;
        eye.position.copy(camera.position);
        eye.position.y *= -1;
        eye.quaternion.set(-q.x, q.y, -q.z, q.w);
        eye.fov = camera.fov;
        eye.aspect = camera.aspect;
        eye.near = camera.near;
        eye.far = camera.far;
        eye.coordinateSystem = renderer.coordinateSystem;
        eye.zoom = camera.zoom * 0.86;
        eye.updateProjectionMatrix();
        eye.updateMatrixWorld();
        renderer.render(scene, eye);
        matrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
        last = elapsed;
      }
      initialized = true;
    } finally {
      THREE.RendererUtils.restoreRendererState(renderer, state);
    }
  }
  return {
    sample,
    render,
    invalidate: () => {
      last = -Infinity;
    },
    dispose: () => map.dispose(),
  };
}
