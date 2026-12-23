import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import { proceduralBumpNormal } from '@engine/three/procedural-bump';
import * as THREE from 'three/webgpu';
import {
  abs,
  float,
  materialColor,
  max,
  mix,
  mx_noise_float,
  positionLocal,
  round,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  distanceToLip,
  LOAD_COUNT,
  releaseTime,
  RELEASE_INTERVAL,
  ROLLER_SPEED,
} from '@/gameplay/airdrop';
import { lettering } from '../../markings';

export function bundleFabric(bag: DisposableBag) {
  const { texture, ctx: c } = createPaint(1536, 1536, bag);
  for (let i = 0; i < 4; i++) {
    c.save();
    c.translate((i % 2) * 768, (i >> 1) * 768);
    c.scale(0.75, 0.75);
    canvasPanel(c, i);
    c.restore();
  }
  return texture;
}

function canvasPanel(c: CanvasRenderingContext2D, side: number) {
  const grad = c.createLinearGradient(0, 0, 0, 1024);
  c.beginPath();
  c.rect(0, 0, 1024, 1024);
  c.clip();
  grad.addColorStop(0, '#4c4734');
  grad.addColorStop(0.13, '#89805e');
  grad.addColorStop(0.63, '#796f50');
  grad.addColorStop(1, '#433d2c');
  c.fillStyle = grad;
  c.fillRect(0, 0, 1024, 1024);
  for (let j = 0; j < 1024; j += 3) {
    c.fillStyle = '#ffead317';
    c.fillRect(j, 0, 1, 1024);
    c.fillStyle = '#221a141a';
    c.fillRect(0, j, 1024, 1);
  }
  for (let j = 0; j < 1151; j++) {
    const x = (j * 317 + side * 233) % 1024,
      y = (j * 179 + side * 61) % 1024;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + 29 * Math.sin(j * 3), y + 11, x + 43 * Math.cos(j), y + 85);
    c.lineWidth = 1 + (j % 5);
    c.strokeStyle = j % 2 ? '#150e0526' : '#fffddb11';
    c.stroke();
  }
  for (const x of [18, 40, 983, 1004]) {
    c.fillStyle = '#160c0566';
    c.fillRect(x, 0, 4, 1024);
    c.fillStyle = '#d2b781a2';
    for (let y = 3; y < 1024; y += 8) c.fillRect(x + 4, y, 1.8, 5);
  }
  if (side === 0 || side === 2) {
    c.fillStyle = '#c1b795';
    c.fillRect(431, 294, 163, 106);
    c.fillStyle = '#cc5829';
    c.fillRect(431, 294, 163, 23);
    lettering(c, 'RELIEF', 511, 344, 131, 29, '#302e27');
    for (let j = 0; j < 27; j++) {
      c.fillStyle = '#34332c';
      c.fillRect(450 + j * 4.6, 368, 1 + (j % 3), 18);
    }
  } else {
    c.save();
    c.translate(side === 1 ? 311 : 716, 328);
    c.rotate(side === 1 ? -0.027 : 0.059);
    c.fillStyle = '#c8bda4';
    c.fillRect(-48, -51, 96, 119);
    c.fillStyle = '#333631';
    c.fillRect(-42, -44, 84, 23);
    lettering(c, 'WATER', 0, -32, 74, 14, '#c9c7b1');
    for (let i = 0; i < 11; i++) c.fillRect(-39, -11 + 6 * i, 77 - ((i * 17) % 42), 2);
    c.restore();
    lettering(c, 'H₂O', 512, 675, 151, 71, '#343326');
  }
  c.fillStyle = '#df792b';
  c.fillRect(0, 67, 1024, 41);
  c.fillStyle = '#d0be90';
  c.fillRect(0, 118, 1024, 7);
  c.fillStyle = '#1a150e44';
  for (let i = 0; i < 830; i++) c.fillRect((i * 227) % 1024, (i * 91) % 1024, (i % 5) + 1, 1.6);
}

export function holdLining(bag: DisposableBag) {
  const { texture, ctx: c } = createPaint(4096, 768, bag);
  c.scale(2, 2);
  c.fillStyle = '#686965';
  c.fillRect(0, 0, 2048, 384);
  for (let i = 0; i < 29; i++) {
    const x = 34 + i * 57.46;
    c.fillStyle = '#3a3a3c';
    c.fillRect(x, 0, 9, 384);
    c.fillStyle = '#b6b3ac';
    c.fillRect(x + 5, 0, 3, 384);
    const light = c.createRadialGradient(x, 104, 2, x, 104, 89);
    light.addColorStop(0, '#e3d5b8ae');
    light.addColorStop(1, '#dfa65700');
    c.fillStyle = light;
    c.fillRect(x - 112, 0, 224, 222);
    const shadow = c.createLinearGradient(x, 0, x + 57.46, 0);
    shadow.addColorStop(0, '#211b178a');
    shadow.addColorStop(0.17, '#1516170f');
    shadow.addColorStop(0.78, '#15161708');
    shadow.addColorStop(1, '#0f111766');
    c.fillStyle = shadow;
    c.fillRect(x, 0, 57.46, 384);
    for (const y of [42, 86, 122, 184, 291, 343]) {
      c.fillStyle = '#262520aa';
      c.fillRect(x + 9, y, 48.5, 1.3);
      c.fillStyle = '#e8d0ab8f';
      c.fillRect(x + 9, y + 1.3, 48.5, 0.77);
    }
    for (const h of [211, 302, 351]) {
      c.fillStyle = '#11141895';
      c.fillRect(x + 16, h, 29, 14);
      c.fillStyle = '#d6bc86ab';
      c.fillRect(x + 21, h + 2, 20, 2);
    }
    for (let j = 0; j < 45; j++) {
      c.fillStyle = '#0a0b0d91';
      c.fillRect(x + 3.34, 4 + j * 8.42, 1.94, 1.94);
      c.fillStyle = '#dbcaa998';
      c.fillRect(x + 3.36, 4.27 + j * 8.42, 1.17, 0.69);
    }
    if (i % 3 === 1) {
      c.fillStyle = '#151413b1';
      c.fillRect(x + 22, 256, 24, 17);
      lettering(c, String(100 + i), x + 34, 265, 18, 8, '#e6dcbd');
      c.fillStyle = '#eca158';
      c.fillRect(x + 22, 254, 24, 2.43);
    }
  }
  for (let j = 0; j < 13637; j++) {
    const x = (j * 137.34) % 2048,
      y = (j * 241.59) % 384;
    c.fillStyle = j % 2 ? '#24272724' : '#d9d8ca22';
    c.fillRect(x, y, 1.83 + Math.sin(j), 0.53 + (j % 2));
  }
  return texture;
}

export function rollerShadows(
  bag: DisposableBag,
  ramp: THREE.Object3D,
  hold: THREE.Object3D,
  lip: number,
) {
  const head = uniform(new THREE.Vector2());
  const spacing = ROLLER_SPEED * RELEASE_INTERVAL;
  for (const section of [ramp, hold]) {
    const z =
      section === ramp
        ? positionLocal.z.div(Math.cos(Number(ramp.userData['travel']))).add(ramp.position.z)
        : positionLocal.z;
    const toFront = mix(head.x, head.y, positionLocal.x.lessThan(0).select(float(1), float(0))).sub(
      z,
    );
    const row = round(toFront.div(spacing)).clamp(0, LOAD_COUNT / 2 - 1);
    const along = abs(toFront.sub(row.mul(spacing)));
    const across = abs(abs(positionLocal.x).sub(1.159));
    const distance = max(along, across);
    const shade = smoothstep(0.82, 1.18, distance)
      .mul(0.48)
      .add(smoothstep(0.6, 1.47, distance).mul(0.29))
      .add(0.23);
    section.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      const source: unknown = mesh.material;
      if (
        !(source instanceof THREE.MeshStandardMaterial) ||
        !['Nickel', 'Deck', 'Track', 'Alloy'].includes(source.name)
      )
        return;
      const surface = bag.track(
        new THREE.MeshStandardNodeMaterial({
          name: source.name,
          color: source.color,
          roughness: source.roughness,
          metalness: source.metalness,
          vertexColors: source.vertexColors,
          envMapIntensity: source.envMapIntensity,
        }),
      );
      const grain = mx_noise_float(
        vec3(positionLocal.x.mul(105), z.mul(6.5), positionLocal.y.mul(28)),
      );
      const wear = grain.mul(0.165).add(mx_noise_float(positionLocal.mul(3.67)).mul(0.079));
      surface.colorNode = materialColor.mul(shade).mul(wear.add(1));
      surface.normalNode = proceduralBumpNormal(grain, source.name === 'Deck' ? 0.0018 : 0.00057);
      surface.roughnessNode = shade
        .oneMinus()
        .mul(0.43)
        .add(source.roughness)
        .sub(wear)
        .clamp(0.19, 0.98);
      mesh.material = surface;
    });
  }
  const position = (index: number, t: number) =>
    lip - distanceToLip(index, t) + Math.max(0, t - releaseTime(index)) * ROLLER_SPEED;
  return (t: number) => {
    head.value.set(position(0, t), position(1, t));
  };
}

export function compressionPad(bag: DisposableBag) {
  const { ctx: c, texture } = createPaint(1024, 64, bag);
  c.fillStyle = '#b78555';
  c.fillRect(0, 0, 1024, 64);
  for (let j = 0; j < 147; j++) {
    const x = j * 6.98;
    c.fillStyle = '#633c25';
    c.fillRect(x, 0, 2 + Math.cos(j * 5.3), 64);
    c.fillStyle = '#f1c494';
    c.fillRect(x + 2, 0, 1.3, 64);
    c.fillStyle = j % 3 === 0 ? '#3a20142b' : '#fcce7532';
    c.fillRect(x, 0, 7, 64);
  }
  const edge = c.createLinearGradient(0, 0, 0, 64);
  edge.addColorStop(0, '#3b2415bc');
  edge.addColorStop(0.31, '#3b241508');
  edge.addColorStop(0.87, '#3b241503');
  edge.addColorStop(1, '#381b129e');
  c.fillStyle = edge;
  c.fillRect(0, 0, 1024, 64);
  return texture;
}
