import * as THREE from 'three/webgpu';
import { positionWorld, varying } from 'three/tsl';
import { createMissiles, IMPACT_LIFE, SMOKE_LIFE } from './missiles';
import { type installBays, TAIL } from './weapon-models';
import { IGNITION_DELAY } from '@/simulation/weapon-bay';
import { EXHAUST_LAYER, HUD_LAYER } from '@/config/constants';
import { createPaint } from '@engine/three/canvas-texture';
import type { DisposableBag } from '@engine/core/disposable';
import { createCannon, MAX_LIVE_ROUNDS, MUZZLE } from './cannon';
import type { AssemblyContext, AircraftWeapons } from '../../runtime';

const { smoothstep } = THREE.MathUtils;

// Soft white core with an amber skirt. Turbulent opacity for the smoke pass.
function particleMap(smoke: boolean) {
  const n = 96;
  const pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) * 2) / n - 1;
    const y = ((Math.floor(i / n) + 0.5) * 2) / n - 1;
    const r = x * x + y * y;
    const noise =
      Math.sin(x * 14 + Math.sin(y * 13)) * Math.sin(y * 9 - x * 6) +
      0.5 * Math.cos(x * 26 + y * 17) * Math.sin(y * 27) +
      0.15 * Math.cos(x * 53 - y * 49);
    const alpha = smoke
      ? (1 - smoothstep(r + 0.09 * noise, 0, 0.85)) * (0.62 + 0.23 * noise)
      : Math.exp(-r * 23) * 0.76 + Math.exp(-r * 5) * 0.24;
    pixels[4 * i] = 255;
    pixels[4 * i + 1] = smoke ? 255 : 60 + 195 * Math.exp(-r * 33);
    pixels[4 * i + 2] = smoke ? 255 : 14 + 241 * Math.exp(-r * 66);
    pixels[4 * i + 3] = Math.round(alpha * 255);
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Two streamed draws for the entire burst, including impacts. Build quads in
// world space so transparent particles still depth-test against the airframe.
function batch(
  bag: DisposableBag,
  smoke: boolean,
  cloudTransmission: AssemblyContext<'f-35b'>['cloudTransmission'],
) {
  const capacity = MAX_LIVE_ROUNDS * (smoke ? 5 : 4) + (smoke ? 1200 : 160);
  const geometry = bag.track(new THREE.BufferGeometry());
  const pos = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(
    THREE.DynamicDrawUsage,
  );
  const color = new THREE.BufferAttribute(new Float32Array(capacity * 16), 4).setUsage(
    THREE.DynamicDrawUsage,
  );
  const uv = new THREE.BufferAttribute(new Float32Array(capacity * 8), 2);
  const indices = [];
  for (let i = 0; i < capacity * 4; i += 4) {
    uv.setXY(i, 0, 0)
      .setXY(i + 1, 0, 1)
      .setXY(i + 2, 1, 1)
      .setXY(i + 3, 1, 0);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  geometry.setAttribute('position', pos);
  geometry.setAttribute('color', color);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(indices);
  const material = bag.track(
    new THREE.MeshBasicNodeMaterial({
      map: bag.track(particleMap(smoke)),
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      // Preserve the airframe AA mask in the HDR target's alpha channel.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: smoke ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
  );
  // Transparent quads have no scene depth. Draw after cloud resolve and
  // integrate only up to each corner, sharing the result across its pixels.
  if (cloudTransmission) material.opacityNode = varying(cloudTransmission(positionWorld));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.set(EXHAUST_LAYER);
  mesh.name = smoke ? 'WeaponSmoke' : 'WeaponFlash';
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = smoke ? 5 : 6;
  let count = 0;
  function quad(
    center: THREE.Vector3,
    axis: THREE.Vector3,
    side: THREE.Vector3,
    red: number,
    green: number,
    blue: number,
    alpha: number,
  ) {
    for (let i = 0; i < 4; i++) {
      const u = i < 2 ? -1 : 1;
      const v = i === 0 || i === 3 ? -1 : 1;
      pos.setXYZ(
        count,
        center.x + axis.x * u + side.x * v,
        center.y + axis.y * u + side.y * v,
        center.z + axis.z * u + side.z * v,
      );
      color.setXYZW(count++, red, green, blue, alpha);
    }
  }
  function flush() {
    mesh.visible = count > 0;
    if (count) {
      geometry.setDrawRange(0, count * 1.5);
      for (const buffer of [pos, color]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, count * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
    count = 0;
  }
  return { mesh, quad, flush };
}

// Fixed bore reference. Project it from the pod so it stays on the aircraft
// axis when the pilot looks around. No targeting or range solution is implied.
function boreSight(bag: DisposableBag) {
  const { ctx, texture } = createPaint(160, 160, bag);
  ctx.translate(80, 80);
  ctx.strokeStyle = '#78ff99';
  ctx.shadowColor = '#002614';
  ctx.shadowBlur = 5;
  ctx.lineWidth = 7;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, 49, 0.21, Math.PI / 2 - 0.21);
    ctx.moveTo(41, 0);
    ctx.lineTo(72, 0);
    ctx.stroke();
    ctx.rotate(Math.PI / 2);
  }
  const mesh = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(35, 35)),
    bag.track(
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    ),
  );
  mesh.name = 'GunBoresight';
  mesh.layers.set(HUD_LAYER);
  mesh.renderOrder = 1000;
  mesh.visible = false;
  return mesh;
}

export function installWeapons(
  {
    bag,
    params,
    sampleElevation,
    cloudTransmission,
  }: Pick<AssemblyContext<'f-35b'>, 'bag' | 'params' | 'sampleElevation' | 'cloudTransmission'>,
  root: THREE.Object3D,
  bays: ReturnType<typeof installBays>,
): AircraftWeapons {
  const gun = createCannon(sampleElevation);
  const world = new THREE.Group();
  world.name = 'F35B_Weapons';
  const missiles = createMissiles(sampleElevation);
  const bodies: THREE.Mesh[] = [];
  const sound = { motor: 0, pan: 0, impact: 0 };
  const light = bag.track(new THREE.PointLight(0xff8e36, 0, 5));
  const glow = batch(bag, false, cloudTransmission);
  const smoke = batch(bag, true, cloudTransmission);
  const sight = boreSight(bag);
  world.add(light, glow.mesh, smoke.mesh, sight);
  const origin = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const side = new THREE.Vector3();
  const center = new THREE.Vector3();
  const along = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const viewRight = new THREE.Vector3();
  const viewUp = new THREE.Vector3();
  const viewForward = new THREE.Vector3();
  const direction = new THREE.Vector3();

  function puff(
    emit: typeof glow.quad,
    p: THREE.Vector3,
    r: number,
    angle: number,
    a: number,
    red: number,
    green: number,
    blue: number,
  ) {
    const x = r * Math.cos(angle);
    const y = r * Math.sin(angle);
    axis.copy(viewRight).multiplyScalar(x).addScaledVector(viewUp, y);
    side.copy(viewUp).multiplyScalar(x).addScaledVector(viewRight, -y);
    emit(p, axis, side, red, green, blue, a);
  }

  function streak(
    p: THREE.Vector3,
    dir: THREE.Vector3,
    length: number,
    width: number,
    intensity: number,
  ) {
    // Include an end-on disc when looking down the bore in the cockpit.
    along.subVectors(eye, p).normalize();
    side.crossVectors(along, dir);
    const sin = side.length();
    if (sin < 0.00001) side.copy(viewUp);
    else side.multiplyScalar(1 / sin);
    axis.crossVectors(side, along).multiplyScalar(width + length * sin);
    side.multiplyScalar(width);
    glow.quad(p, axis, side, intensity, intensity * 0.5, intensity * 0.17, 1);
  }

  function impact(p: THREE.Vector3, age: number, lit: number, brightness: number) {
    const water = p.y === 0;
    const fade = (1 - age / IMPACT_LIFE) ** 2;
    const flash = brightness * (1 - smoothstep(age, 0.04, 0.36));
    center.copy(p);
    center.y += 1.6;
    if (flash && !water) puff(glow.quad, center, 17 + age * 24, 0, flash, 18, 6.5, 1.8);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const speed = 7 + (i % 5) * 2;
      const radius = (water ? 0.42 : 1) * speed * Math.min(age, 0.95);
      const rise = water ? (15 + (i % 7) * 2.1) * age - 11 * age * age : age * (4 + (i % 4));
      center.set(p.x + Math.cos(a) * radius, p.y + Math.max(0.4, rise), p.z + Math.sin(a) * radius);
      const size = (water ? 1.5 : 3.4) + (2 + (i % 5)) * age;
      if (water) {
        axis.copy(viewUp).multiplyScalar(size * 1.8);
        side.copy(viewRight).multiplyScalar(size * 0.65);
        smoke.quad(center, axis, side, lit, lit * 1.1, lit * 1.22, fade);
      } else {
        const tone = lit * (0.18 + (i % 4) * 0.084);
        puff(smoke.quad, center, size, a + age, fade, tone, tone * 0.78, tone * 0.62);
        if (flash) puff(glow.quad, center, size * 1.5, a, flash * 0.54, 6, 1.35, 0.16);
      }
    }
  }

  function drawMissiles(lit: number, brightness: number, beam: number, near: number) {
    sound.motor = sound.pan = sound.impact = 0;
    for (const body of bodies) body.visible = false;
    for (const s of missiles.smoke) {
      // Stretch each puff along its projected segment, including the end-on
      // case. Increasing radius, relaxing streak stretch and falling opacity
      // let the wake bloom symmetrically into turbulent puffs.
      const t = s.age / SMOKE_LIFE;
      const r = (0.31 + 3.0 * t) * (1 + 0.22 * Math.sin(s.seed));
      // Dissolve the wake as the chase camera overtakes it. Otherwise the
      // near clip plane cuts a hard, screen-wide edge through the exhaust.
      along.subVectors(eye, s.position);
      const depth = -along.dot(viewForward);
      if (depth <= near + 2) continue;
      const visibility = smoothstep(depth, near + 2, near + 14);
      along.normalize();
      direction.copy(s.wake).addScaledVector(along, -s.wake.dot(along));
      const span = direction.length();
      if (span < 1e-5) direction.copy(viewUp);
      else direction.multiplyScalar(1 / span);
      axis.copy(direction).multiplyScalar(r + (1.38 - 0.58 * t) * span);
      side.crossVectors(along, direction).multiplyScalar(r);
      const opacity = (0.12 + 0.42 * Math.min(1, span / r)) * (1 - t) ** 2;
      smoke.quad(s.position, axis, side, 0.86 * lit, 0.89 * lit, 0.92 * lit, opacity * visibility);
    }
    for (const [i, m] of missiles.flights.entries()) {
      const p = m.position;
      const d = eye.distanceTo(p);
      if (m.impactAge >= 0) {
        impact(p, m.impactAge, lit, brightness);
        const time = m.impactAge - d / 343;
        if (time >= 0) sound.impact += Math.exp(-time * 4) / Math.hypot(1, d / 420);
        continue;
      }
      if (!bodies[i]) {
        const model = bays.store.clone();
        bodies[i] = model;
        world.add(model);
      }
      const body = bodies[i];
      body.visible = true;
      body.position.copy(p);
      body.quaternion.copy(m.attitude);
      if (!m.power) continue;
      const age = m.age - IGNITION_DELAY;
      const surge = Math.exp(-age * 8);
      const volume = (m.power * (1 + surge)) / Math.hypot(1, d / 85);
      if (volume > sound.motor) {
        sound.motor = volume;
        sound.pan = along.subVectors(p, eye).normalize().dot(viewRight);
      }
      direction.set(0, 0, 1).applyQuaternion(m.attitude);
      const length = (2.7 + 0.28 * Math.sin(age * 91) + surge) * m.power;
      const gain = (brightness * m.power * (0.89 + 0.68 * surge)) / (1 + d / 750);
      const width = 0.19 + Math.min(2, d * beam);
      center.copy(p).addScaledVector(direction, TAIL + 0.5 * length);
      streak(center, direction, length, width, gain * 23);
      center.copy(p).addScaledVector(direction, TAIL + 0.19 * length);
      streak(center, direction, length * 0.42, width * 0.56, gain * 44);
      puff(glow.quad, center, width * (4.8 + 3.8 * surge), 0, gain, 5, 1.78, 0.54);
      if (!params.reduceFlashes && age < 0.65 && !light.intensity) {
        light.position.copy(center);
        light.intensity = 96 * m.power * (1 + surge);
      }
    }
  }

  function draw(camera: THREE.PerspectiveCamera, remaining: number) {
    const reduced = params.reduceFlashes;
    const brightness = reduced ? 0.16 : 1;
    const daylight = smoothstep(params.sunElevation, -7, 16);
    const lit = 0.12 + 0.88 * daylight;
    eye.copy(camera.position);
    viewRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    viewUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    origin.copy(MUZZLE).applyQuaternion(root.quaternion).add(root.position);
    direction.set(0, 0, -1).applyQuaternion(root.quaternion);
    light.position.copy(origin).addScaledVector(direction, 0.55);
    if (sight.visible) {
      sight.position.copy(origin).addScaledVector(direction, 500);
      sight.quaternion.copy(root.quaternion);
    }
    const age = gun.flashAge;
    const phase = remaining * 2.4;
    const flash =
      (1 - smoothstep(age, 0.019, 0.062)) * (reduced ? 0.045 : 0.58 + 0.42 * Math.exp(-age * 100));
    light.intensity = reduced ? 0 : flash * (16 + 6 * Math.sin(phase));
    if (flash > 0) {
      const length = 1.62 + 0.48 * Math.sin(phase);
      center.copy(origin).addScaledVector(direction, length * 0.57);
      streak(center, direction, length, 0.41, flash * 25);
      puff(glow.quad, light.position, 1.8, 0, flash, 5, 1.35, 0.24);
      for (let i = 0; i < 5; i++) {
        const a = phase + i * 1.257;
        direction
          .set(Math.cos(a) * 0.52, Math.sin(a) * 0.52, -1)
          .normalize()
          .applyQuaternion(root.quaternion);
        const size = 0.62 + 0.25 * Math.cos(a * 3);
        center.copy(origin).addScaledVector(direction, size);
        streak(center, direction, size, 0.15, flash * 13);
      }
    }
    const beam = 0.0028 * Math.tan((camera.fov * Math.PI) / 360);
    for (const r of gun.rounds) {
      const { position: p, impactAge: t, seed } = r;
      if (r.age < 0.42) {
        const fade = (1 - r.age / 0.42) ** 2;
        // Stretch the gas cloud into the slipstream. Adjacent emissions
        // overlap at cruise speed but stay compact in a hover.
        axis.copy(viewRight).multiplyScalar(0.65 + r.age * 5);
        side.copy(viewUp).multiplyScalar(0.65 + r.age * 5);
        along.subVectors(eye, r.smoke).normalize();
        direction.copy(r.wake).addScaledVector(along, -r.wake.dot(along));
        axis.addScaledVector(direction, Math.sign(direction.dot(axis)) * 0.012);
        side.addScaledVector(direction, Math.sign(direction.dot(side)) * 0.012);
        smoke.quad(r.smoke, axis, side, 0.57 * lit, 0.56 * lit, 0.54 * lit, 0.34 * fade);
      }
      if (t >= 0) {
        const fade = (1 - t / 0.85) ** 2;
        center.copy(p);
        center.y += 0.24 + t * (r.water ? 9 - 7 * t : 3.4);
        const tint = r.water ? 0.95 : 0.42;
        puff(
          smoke.quad,
          center,
          0.9 + t * (r.water ? 3 : 6),
          seed + t,
          0.87 * fade,
          tint * lit,
          (r.water ? 1 : 0.29) * lit,
          (r.water ? 1.1 : 0.16) * lit,
        );
        if (t < 0.34) {
          for (let j = 0; j < 3; j++) {
            const a = seed + j * 2.094;
            direction.set(Math.cos(a) * 0.63, 1, Math.sin(a) * 0.63).normalize();
            center.copy(p).addScaledVector(direction, t * 15);
            center.y -= 4.9 * t * t;
            if (r.water) {
              axis.copy(direction).multiplyScalar(t * 8 + 0.32);
              side.copy(viewRight).multiplyScalar(0.23 + t * 1.4);
              smoke.quad(center, axis, side, lit, lit, 1.1 * lit, 0.93 * (1 - t / 0.34));
            } else {
              streak(center, direction, 0.57, 0.08, (1 - t / 0.34) * brightness * 6);
            }
          }
        }
        if (t < 0.11 && !r.water) {
          center.copy(p);
          center.y += 0.35;
          puff(glow.quad, center, 2.6, 0, (1 - t / 0.11) * brightness, 12, 4, 0.72);
        }
        continue;
      }
      if (r.age > 1.85) continue;
      const d = eye.distanceTo(p);
      const width = 0.092 + Math.min(1.7, d * beam * 1.7);
      const intensity = ((1 - smoothstep(r.age, 1.35, 1.85)) * (reduced ? 1.6 : 8)) / (1 + d / 480);
      direction.copy(r.velocity).normalize();
      const length = Math.min(r.age * 0.48, 0.0048) * r.velocity.length();
      center.copy(p).addScaledVector(direction, -length);
      streak(center, direction, length, width, intensity);
    }
    viewForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    drawMissiles(lit, brightness, beam, camera.near);
    smoke.flush();
    glow.flush();
  }

  return {
    world,
    get exhaustRoot() {
      return smoke.mesh.visible || glow.mesh.visible ? world : null;
    },
    sound,
    step(dt, velocity, wind, camera, f) {
      if (!f.cannon || !f.weapons) return;
      bays.update(f.weapons);
      missiles.step(dt, f.weapons, root.position, root.quaternion, velocity, wind);
      gun.step(dt, f.cannon, root.position, root.quaternion, velocity, wind);
      if (gun.flashAge < 0.13 && params.cameraMode === 'cockpit' && !params.reduceFlashes) {
        const kick = Math.exp(-gun.flashAge * 28);
        camera.rotateX(0.0016 * kick);
        camera.rotateY(Math.sin(f.cannon.rounds * 2.4) * 0.00075 * kick);
      }
      sight.visible =
        params.cameraMode === 'cockpit' &&
        f.weapons.selected === 'gun' &&
        !f.cannon.safe &&
        f.cannon.rounds > 0;
      draw(camera, f.cannon.rounds);
    },
    rebase(reproject) {
      gun.rebase(reproject);
      missiles.rebase(reproject);
    },
    reset() {
      gun.reset();
      missiles.reset();
      bays.update();
      sound.motor = sound.pan = sound.impact = 0;
      for (const body of bodies) body.visible = false;
      sight.visible = false;
      light.intensity = 0;
      glow.mesh.visible = smoke.mesh.visible = false;
    },
    prepare(render) {
      const { visible } = sight;
      const smokeVisible = smoke.mesh.visible;
      const glowVisible = glow.mesh.visible;
      const hidden: THREE.Object3D[] = [];
      root.traverse((node) => {
        if (node.name === 'BayInterior' && !node.visible) {
          hidden.push(node);
          node.visible = true;
        }
      });
      sight.visible = glow.mesh.visible = smoke.mesh.visible = true;
      try {
        render();
      } finally {
        for (const node of hidden) node.visible = false;
        sight.visible = visible;
        glow.mesh.visible = glowVisible;
        smoke.mesh.visible = smokeVisible;
      }
    },
  };
}
