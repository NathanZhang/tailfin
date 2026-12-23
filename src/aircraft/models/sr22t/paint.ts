import type { DisposableBag } from '@engine/core/disposable';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import * as THREE from 'three/webgpu';
import { racingColors } from '../../paint-patterns';
import { lettering, sponsor } from '../../markings';
import { isMesh } from '../../mesh';
import { LIVERIES, type AircraftFinish } from '@/config/liveries.catalog';
import type { PaintRig, Surface } from '../../flight-livery';

type Ctx = CanvasRenderingContext2D;
const ICE = '#f5f8f7';
function paintCirrus(c: Ctx, original: CanvasImageSource, finish: AircraftFinish, model: string) {
  c.save();
  const width = 4096,
    height = 4096;
  c.drawImage(original, 0, 0, width, height);
  c.scale(width, height);
  for (const port of [true, false]) {
    const v = port ? 0.985 : 0.65;
    const left = (s: number) => (port ? s : 1 - s);
    const y = (h: number) => 1 - v + 0.31 * (1 - (h + 0.54) / 2.15);
    racingColors(c, port, v, finish);
    sponsor(
      c,
      'github',
      finish.github,
      left(0.274),
      y(-0.111),
      0.093,
      0.0128,
      'cirrus',
      LIVERIES[finish.livery].trim,
    );
    sponsor(
      c,
      'x',
      finish.x,
      left(0.392),
      y(-0.111),
      0.096,
      0.0128,
      'cirrus',
      LIVERIES[finish.livery].trim,
    );
    lettering(c, model, left(0.088), y(-0.149), 0.094, 0.0086, ICE);
    for (const u of [0.234, 0.407]) {
      c.fillStyle = '#bbc0c3';
      c.beginPath();
      c.roundRect(left(u) - 0.007, y(0.167), 0.014, 0.003, 0.0014);
      c.fill();
      c.fillStyle = '#384050';
      c.fillRect(left(u) - 0.006, y(0.167) + 0.002, 0.012, 0.0011);
    }
  }
  c.restore();
}

export function prepareCirrusWings(root: THREE.Object3D, bag: DisposableBag) {
  const hull = root.getObjectByName('Fuselage_Body');
  if (!hull) return;
  root.updateMatrixWorld(true);
  const wings: THREE.Mesh[] = [];
  hull.traverse((mesh) => {
    if (!isMesh(mesh)) return;
    if (!Array.isArray(mesh.material) && mesh.material.name === 'Mat_FuselagePaint')
      wings.push(mesh);
  });
  for (const mesh of wings) {
    const position = mesh.geometry.getAttribute('position'),
      atlas = mesh.geometry.getAttribute('uv');
    if (!atlas) continue;
    const p = new THREE.Vector3();
    for (let i = 0; i < atlas.count; i++) {
      if (
        atlas.getX(i) < 0.359 ||
        atlas.getX(i) > 0.461 ||
        atlas.getY(i) < 0.2 ||
        atlas.getY(i) > 0.29
      )
        continue;
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (p.y < -0.7) atlas.setX(i, 0.163 + (atlas.getX(i) - 0.36) * 0.109);
    }
    atlas.needsUpdate = true;
  }
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'GitHub_livery' : 'X_livery';
    const mat = bag.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        name,
        transparent: true,
        opacity: 0.94,
        roughness: 0.32,
        clearcoat: 0.62,
        metalness: 0.13,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        depthWrite: false,
      }),
    );
    for (const mesh of wings) {
      const geometry = new DecalGeometry(
        mesh,
        new THREE.Vector3(side * 3.26, 0.16, 0),
        new THREE.Euler(-Math.PI / 2, 0, 0),
        new THREE.Vector3(2.39, 0.37, 0.92),
      );
      const normal = geometry.getAttribute('normal');
      const top: number[] = [];
      for (let i = 0; i < normal.count; i += 3)
        if (normal.getY(i) > 0.64) top.push(i, i + 1, i + 2);
      if (!top.length) {
        geometry.dispose();
        continue;
      }
      geometry.setIndex(top);
      const sticker = new THREE.Mesh(bag.track(geometry), mat);
      sticker.receiveShadow = true;
      sticker.name = name;
      root.add(sticker);
    }
  }
}

export function cirrusRig(original: CanvasImageSource, model: string): PaintRig {
  const wing = (field: 'github' | 'x'): Surface => ({
    width: 1536,
    height: 256,
    flipY: true,
    field,
    draw(c, finish) {
      c.clearRect(0, 0, 1536, 256);
      sponsor(c, field, finish[field], 768, 128, 1460, 225, 'wing', LIVERIES[finish.livery].trim);
    },
  });
  return {
    surfaces: new Map<string, Surface>([
      [
        'Mat_FuselagePaint',
        { width: 4096, height: 4096, draw: (c, f) => paintCirrus(c, original, f, model) },
      ],
      ['GitHub_livery', wing('github')],
      ['X_livery', wing('x')],
    ]),
  };
}
