import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  dot,
  float,
  Fn,
  If,
  max,
  mix,
  modelPosition,
  modelScale,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import type { TerrainDemSamplers, TerrainShaderUniforms } from '../terrain/terrain-dem-sampler';

type Position = THREE.Node<'vec3'>;
const WIDTH = 12_288;
const PIXELS = 2048;

export function createCityShadows(u: TerrainShaderUniforms, dem: TerrainDemSamplers) {
  const atlas = new THREE.RenderTarget(PIXELS, PIXELS, {
    format: THREE.RedFormat,
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    generateMipmaps: false,
  });
  atlas.texture.name = 'Sunlit building heights';
  const half = WIDTH / 2;
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, 21_000);
  camera.up.set(0, 0, -1);
  const origin = uniform(new THREE.Vector3());
  const incline = uniform(new THREE.Vector2());
  const active = uniform(0);
  const eye = uniform(new THREE.Vector2());
  const focus = uniform(new THREE.Vector2());
  const radius = uniform(4000);
  const site = attribute('aSite', 'vec4');
  const shrink = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const elevation = smoothstep(float(16), float(135), site.z);
    const distance = xz.sub(focus);
    const extent = radius.mul(mix(float(0.74), float(1.14), elevation));
    const t = dot(distance, distance).div(extent.mul(extent));
    return mix(
      smoothstep(float(0.44), float(1.1), t).oneMinus(),
      float(1),
      smoothstep(float(1), float(1.1), site.w),
    );
  });
  function anchorPosition(casting: boolean) {
    return Fn(() => {
      const base = site.xy.mul(modelScale.xz).add(modelPosition.xz);
      const ground = max(dem.sampleTerrainDemTSL(base).x, float(0));
      const anchored = site.z.equal(-1).or(site.z.equal(-3)).select(float(0), ground);
      const offset = positionLocal.xz.mul(modelScale.xz).add(modelPosition.xz).sub(eye);
      const curvature = dot(offset, offset).div(2 * 6_371_000);
      const height = anchored
        .add(positionLocal.y.mul(shrink(base)))
        .sub(curvature)
        .toVar();
      const xz = casting
        ? positionLocal.xz.sub(incline.mul(height.sub(origin.y)).div(modelScale.xz))
        : positionLocal.xz;
      return vec3(xz.x, height, xz.y);
    })();
  }
  const caster = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    toneMapped: false,
    blending: THREE.NoBlending,
  });
  caster.positionNode = anchorPosition(true);
  caster.colorNode = vec3(max(float(0), positionWorld.y), 0, 0);
  const sample = Fn(([at]: [Position]) => {
    const amount = float(1).toVar();
    If(active.greaterThan(0.5), () => {
      const point = at.sub(origin);
      const uv = point.xz.sub(incline.mul(point.y)).div(WIDTH).add(0.5).toVar();
      const edge = abs(uv.sub(0.5));
      const valid = smoothstep(float(0.42), float(0.495), max(edge.x, edge.y)).oneMinus();
      const shadow = float(0).toVar();
      for (const [x, y] of [
        [0.55, 0.19],
        [-0.19, 0.55],
        [-0.55, -0.19],
        [0.19, -0.55],
      ] as const) {
        const depth = texture(atlas.texture, uv.add(vec2(x / PIXELS, y / PIXELS))).level(
          float(0),
        ).x;
        shadow.addAssign(smoothstep(float(4), float(15), depth.sub(at.y)));
      }
      amount.assign(clamp(float(1).sub(shadow.mul(valid).mul(0.206)), float(0.15), float(1)));
    });
    return amount;
  });
  let stale = true,
    initialized = false;
  const sun = new THREE.Vector3();
  let lastDraw = -Infinity;
  const step = WIDTH / PIXELS;
  const snap = (v: number) => Math.round(v / step) * step;
  function render(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    facades: THREE.Material,
    elevation: number,
    viewpoint: THREE.Vector3,
  ) {
    eye.value.set(viewpoint.x, viewpoint.z);
    const light = u.uSunDir.value;
    const enabled = scene.visible && scene.children.length > 0 && light.y > 0.035;
    active.value = enabled ? 1 : 0;
    if (initialized && !enabled) return;
    const elapsed = u.uElapsed.value;
    const p = focus.value;
    if (
      initialized &&
      !stale &&
      Math.abs(elapsed - lastDraw) < 0.42 &&
      sun.distanceToSquared(light) < 0.000001
    )
      return;
    const { x, z, y } = light;
    sun.copy(light);
    incline.value.set(x, z).divideScalar(Math.max(y, 0.105));
    origin.value.set(snap(p.x), snap(elevation), snap(p.y));
    camera.position.set(origin.value.x, 12_000, origin.value.z);
    camera.lookAt(origin.value);
    const state = THREE.RendererUtils.resetRendererState(
      renderer,
      THREE.RendererUtils.saveRendererState(renderer),
    );
    try {
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(atlas);
      for (const mesh of scene.children) (mesh as THREE.Mesh).material = caster;
      renderer.render(scene, camera);
      lastDraw = elapsed;
      stale = false;
      initialized = true;
    } finally {
      for (const mesh of scene.children) (mesh as THREE.Mesh).material = facades;
      THREE.RendererUtils.restoreRendererState(renderer, state);
    }
  }
  return {
    render,
    sample,
    focus,
    radius,
    position: anchorPosition(false),
    invalidate() {
      stale = true;
    },
    dispose() {
      caster.dispose();
      atlas.dispose();
    },
  };
}
export type CityShadows = ReturnType<typeof createCityShadows>;
