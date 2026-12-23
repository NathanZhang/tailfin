import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import {
  Fn,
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
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { IGNITION, ignition } from '@/gameplay/launch';
import { ease } from '@engine/core/math';

function turbulence(bag: DisposableBag) {
  const n = 128;
  const values = new Uint8Array(n * n);
  let seed = 1097;
  for (let i = 0; i < values.length; i++) {
    seed = Math.imul(seed, 16807) >>> 0;
    values[i] = seed >>> 24;
  }
  const map = bag.track(new THREE.DataTexture(values, n, n, THREE.RedFormat));
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

function hotGas(bag: DisposableBag) {
  const field = turbulence(bag);
  const time = uniform(0);
  const throttle = uniform(0);
  const mat = bag.track(
    new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const count = 18;
  mat.colorNode = Fn(() => {
    const origin = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const ray = normalize(origin.sub(positionLocal)).toVar();
    const half = vec3(4.6, 4.6, 18);
    const center = vec3(0, 0, 18);
    const inv = vec3(1).div(ray.add(vec3(0.000001)));
    const near = center.sub(half).sub(positionLocal).mul(inv);
    const far = center.add(half).sub(positionLocal).mul(inv);
    const exit = max(near, far).toVar();
    const step = max(0, min(exit.x, min(exit.y, exit.z)))
      .div(count)
      .toVar();
    const cursor = positionLocal.add(ray.mul(step.mul(0.5))).toVar();
    const light = vec3(0).toVar();
    const front = min(35.9, throttle.mul(35.8).add(0.1)).toVar();
    const spread = throttle.mul(0.041).add(0.036).toVar();
    const hotLength = throttle.mul(0.6).add(0.4).toVar();
    Loop(count, () => {
      const z = max(0, cursor.z).toVar();
      const flow = vec2(cursor.x.mul(0.72).add(cursor.y.mul(0.42)), z.mul(0.36).sub(time.mul(19.2)))
        .mul(0.018)
        .toVar();
      const noise = texture(field, flow)
        .level(float(0))
        .r.mul(0.68)
        .add(
          texture(field, flow.mul(2.81).add(vec2(cursor.y.mul(0.06), time.mul(0.28))))
            .level(float(0))
            .r.mul(0.32),
        )
        .toVar();
      const shock = sin(z.mul(2.24).div(z.mul(0.021).add(1)).sub(0.81))
        .mul(exp(z.mul(-0.124)))
        .toVar();
      const radius = float(0.536)
        .add(z.mul(spread))
        .add(noise.sub(0.5).mul(z).mul(spread).mul(1.56))
        .add(shock.mul(0.142))
        .toVar();
      const d = cursor.xy.dot(cursor.xy).div(radius.mul(radius)).toVar();
      const core = exp(d.mul(-3.16).sub(z.mul(0.137)))
        .mul(shock.mul(0.945).add(1))
        .toVar();
      const haze = exp(d.mul(-1.711).sub(z.mul(0.118)))
        .mul(noise.mul(noise).mul(3.84).add(0.061))
        .toVar();
      const edge = smoothstep(front.mul(0.51), front, z).oneMinus();
      const tint = mix(
        vec3(0.049, 0.76, 4.87),
        vec3(4.04, 0.726, 0.055),
        smoothstep(1.48, 6.14, z.mul(hotLength)),
      );
      const hot = mix(
        vec3(1.328, 2.91, 5.349),
        vec3(7.03, 3.086, 0.47),
        smoothstep(0.64, 7, z.mul(hotLength)),
      );
      const stream = core.mul(hot).add(haze.mul(tint));
      light.addAssign(stream.mul(edge).mul(step));
      cursor.addAssign(ray.mul(step));
    });
    const radiance = light.mul(throttle.sqrt()).mul(0.236);
    return vec4(radiance, exp(radiance.r.mul(-1.52)).oneMinus());
  })();
  return { mat, throttle, time };
}

function halo(bag: DisposableBag) {
  const n = 128;
  const pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = ((i % n) + 0.5) / n - 0.5,
      y = (Math.floor(i / n) + 0.5) / n - 0.5;
    const d = Math.hypot(x, y) * 2;
    const alpha =
      (Math.exp(-d * 6.13) * 0.78 + Math.exp(-d * d * 2.89) * 0.156) * (1 - ease(0.66, 1, d));
    pixels.set([255, 216, 156, Math.floor(alpha * 255)], 4 * i);
  }
  const tex = bag.track(new THREE.DataTexture(pixels, n, n));
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return bag.track(
    new THREE.SpriteMaterial({
      map: tex,
      fog: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      transparent: true,
    }),
  );
}

export function createExhaust(world: THREE.Group, mount: THREE.Object3D, bag: DisposableBag) {
  const volume = bag.track(new THREE.BoxGeometry(9.2, 9.2, 36).translate(0, 0, 18));
  const flame = hotGas(bag);
  const aura = halo(bag);
  const lamp = bag.track(new THREE.PointLight(0xffae65, 0, 63, 1.96));
  const jets = new THREE.Group();
  jets.name = 'RocketExhaust';
  const bells = ['L', 'R'].map((side) => mount.getObjectByName('Exhaust' + side)!);
  const center = new THREE.Vector3().lerpVectors(bells[0]!.position, bells[1]!.position, 0.5);
  const cores: THREE.MeshStandardMaterial[] = [];
  mount.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const m: unknown = node.material;
    if (!(m instanceof THREE.MeshStandardMaterial) || m.name !== 'Core') return;
    const lit = bag.track(m).clone();
    lit.emissive.set(0xffbd77);
    node.material = lit;
    cores.push(lit);
  });
  const halos = bells.map((bell) => {
    const gas = new THREE.Mesh(volume, flame.mat);
    gas.position.subVectors(bell.position, center);
    gas.renderOrder = 7;
    const light = new THREE.Sprite(aura);
    light.position.copy(gas.position);
    light.position.z += 0.573;
    light.renderOrder = 8;
    jets.add(gas, light);
    return light;
  });
  world.add(jets, lamp);
  function hide() {
    jets.visible = false;
    lamp.intensity = 0;
    for (const core of cores) core.emissiveIntensity = 0;
    flame.throttle.value = 0;
  }
  return {
    hide,
    prepare() {
      jets.visible = true;
    },
    align(vehicle: THREE.Object3D) {
      vehicle.getWorldQuaternion(jets.quaternion);
      return vehicle.localToWorld(jets.position.copy(center));
    },
    update(t: number, reduce: boolean, cloud: number) {
      const u = ignition(t, jets.position.y);
      if (!u) {
        hide();
        return;
      }
      jets.visible = true;
      const age = t - IGNITION;
      const surge = reduce ? 0 : Math.exp(-((age - 0.206) ** 2) / 0.057);
      const varying = reduce ? 1 : 1 + 0.029 * Math.sin(age * 27.43) + 0.016 * Math.sin(age * 41.7);
      for (const core of cores) core.emissiveIntensity = u * (4.17 + 1.22 * surge) * varying;
      flame.time.value = age;
      flame.throttle.value = u * varying;
      aura.opacity = u * (0.059 + 0.053 * cloud + surge * 0.302);
      for (const light of halos)
        light.scale.setScalar((9.6 + surge * 7.92 + cloud * 9.7) * varying);
      lamp.position
        .set(0, 0, 1.34 + 1.5 * u)
        .applyQuaternion(jets.quaternion)
        .add(jets.position);
      lamp.intensity = u * (116.7 + surge * 205) * varying;
    },
  };
}
