import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  cameraPosition,
  exp,
  float,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalize,
  positionLocal,
  sin,
  smoothstep,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { VehicleContext } from '@/plugins/sdk';

function noiseVolume(bag: VehicleContext['bag']) {
  const n = 64;
  let seed = 183641;
  const data = new Uint8Array(n * n * n);
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = bag.track(new THREE.Data3DTexture(data, n, n, n));
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function createPlume(bag: VehicleContext['bag']) {
  const noise = noiseVolume(bag);
  const time = uniform(0),
    front = uniform(0),
    tail = uniform(0),
    power = uniform(0);
  const wind = uniform(new THREE.Vector2());
  const material = bag.track(
    new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const steps = 44;
  material.colorNode = Fn(() => {
    const viewer = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.toVar();
    const ray = normalize(viewer.sub(positionLocal)).toVar();
    const inv = vec3(1).div(ray.add(vec3(0.000001)));
    const a = vec3(-20, -20, 0).sub(positionLocal).mul(inv);
    const b = vec3(20, 20, 54).sub(positionLocal).mul(inv);
    const exit = max(a, b).toVar();
    const near = float(0).toVar();
    const far = min(exit.x, min(exit.y, exit.z)).toVar();
    function clip(distance: THREE.Node<'float'>, slope: THREE.Node<'float'>) {
      const crossing = distance.negate().div(slope.add(0.0000001)).toVar();
      near.assign(max(near, slope.greaterThan(0.000001).select(crossing, -1e5)));
      far.assign(min(far, slope.lessThan(-0.000001).select(crossing, 1e5)));
    }
    for (const axis of ['x', 'y'] as const) {
      for (const sign of [-1, 1]) {
        clip(
          positionLocal.z.mul(0.37).add(0.215).add(positionLocal[axis].mul(sign)),
          ray.z.mul(0.37).add(ray[axis].mul(sign)),
        );
      }
    }
    clip(front.sub(positionLocal.z), ray.z.negate());
    clip(positionLocal.z.sub(tail).add(0.25), ray.z);
    const stride = max(0, far.sub(near)).div(steps).toVar();
    const sample = positionLocal.add(ray.mul(near.add(stride.mul(0.5)))).toVar();
    const light = vec3(0).toVar(),
      coverage = float(0).toVar();
    If(stride.greaterThan(0.000001), () => {
      Loop(steps, () => {
        const z = sample.z;
        If(z.lessThan(front).and(z.greaterThan(tail.sub(0.025))), () => {
          const r = z.mul(0.154).add(0.141).toVar();
          const lift = z.mul(z).mul(0.00112);
          const drift = wind.mul(z.mul(z).mul(0.00086));
          const offset = sample.xy.sub(drift).sub(vec2(0, lift)).toVar();
          const d = offset.length().div(r).toVar();
          If(d.lessThan(1.66), () => {
            const flow = z.sub(time.mul(33.7)).toVar();
            const nozzle = smoothstep(0.62, 9.47, z).oneMinus().toVar();
            const uv = vec3(offset.mul(nozzle.mul(0.463).add(1)), flow.mul(0.63))
              .mul(0.00976)
              .toVar();
            const curl = texture3D(noise, uv).level(float(0)).r.sub(0.5).toVar();
            const grain = texture3D(noise, uv.mul(2.37).add(curl.mul(0.014)))
              .level(float(0))
              .r.sub(0.5)
              .toVar();
            const filaments = texture3D(noise, uv.mul(8.27).add(vec3(curl, grain, time).mul(0.064)))
              .level(float(0))
              .r.sub(0.5);
            const spit = texture3D(
              noise,
              vec3(offset.mul(0.176), flow.mul(0.0124)).add(vec3(curl, grain, curl).mul(0.126)),
            )
              .level(float(0))
              .r.sub(0.5);
            const surface = smoothstep(0.18, 0.84, d).mul(nozzle).toVar();
            const tongues = texture3D(
              noise,
              vec3(offset.mul(0.137), z.mul(0.041).sub(time.mul(0.236))).add(
                vec3(grain, curl, grain).mul(0.224),
              ),
            )
              .level(float(0))
              .r.sub(0.5);

            const radius = offset
              .sub(vec2(curl, grain).mul(r).mul(nozzle).mul(0.595))
              .length()
              .div(r);
            const eddy = curl.mul(1.496).add(grain.mul(1.117)).add(filaments.mul(0.674));
            const edge = smoothstep(front.sub(min(front.mul(0.47), 14)), front, z);
            const start = smoothstep(tail.sub(0.26), tail.add(0.19), z);
            const turbulent = float(0.967)
              .sub(radius.mul(1.097))
              .sub(z.mul(0.0139))
              .sub(edge.mul(0.58))
              .add(eddy.mul(float(0.817).sub(nozzle.mul(0.263))))
              .add(spit.mul(nozzle.mul(0.427).add(surface.mul(1.27))))
              .add(tongues.mul(surface.mul(1.71)))
              .sub(nozzle.mul(0.123))
              .add(sin(flow.mul(0.7)).mul(0.061));
            const jetCore = nozzle.mul(1.82).sub(0.711).sub(radius.mul(2.12)).sub(edge);
            const heat = max(jetCore, turbulent).toVar();
            const density = smoothstep(-0.151, 0.335, heat)
              .mul(smoothstep(0.77, 1.535, d).oneMinus())
              .mul(start)
              .mul(edge.oneMinus())
              .mul(power);
            const alpha = exp(
              density
                .mul(stride)
                .mul(float(2.68).div(z.mul(0.166).add(1)).add(0.417))
                .negate(),
            )
              .oneMinus()
              .toVar();
            const soot = mix(
              vec3(0.069, 0.033, 0.028),
              vec3(0.643, 0.028, 0.003),
              smoothstep(-0.14, 0.137, heat),
            );
            const orange = mix(soot, vec3(3.74, 0.657, 0.017), smoothstep(0.09, 0.447, heat));
            const core = mix(orange, vec3(7.93, 4.86, 1.27), smoothstep(0.498, 1.173, heat));
            light.assign(mix(light, core, alpha));
            coverage.addAssign(coverage.oneMinus().mul(alpha));
          });
        });
        sample.addAssign(ray.mul(stride));
      });
    });
    return vec4(light, coverage);
  })();
  const volume = bag.track(
    new THREE.CylinderGeometry(20.5, 0.215, 54, 32).rotateX(Math.PI / 2).translate(0, 0, 27),
  );
  const jet = new THREE.Mesh(volume, material);
  jet.name = 'Fire jet';
  jet.visible = false;
  jet.renderOrder = 5;
  return { jet, time, front, tail, power, wind };
}
