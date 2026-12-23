import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import * as THREE from 'three/webgpu';

export function weatherPanels(bag: DisposableBag, skin: THREE.MeshStandardMaterial) {
  const { texture, ctx: c } = createPaint(2048, 768, bag);
  texture.colorSpace = THREE.NoColorSpace;
  c.fillStyle = '#85c583';
  c.fillRect(0, 0, 2048, 768);
  const edges = [-3.53, -2.794, -1.961, -0.794, 0.153, 1.288, 2.39, 3.063, 3.63];
  for (const port of [true, false]) {
    c.save();
    c.translate(port ? 0 : 2048, port ? 192 : 576);
    c.scale(((port ? 1 : -1) * 2048) / 50, 768 / 16);
    for (let i = 0; i < 38; i++) {
      const s = 2.92 + i * 1.19;
      for (let j = 1; j < edges.length; j++) {
        const low = edges[j - 1]!,
          high = edges[j]!;
        const wear = Math.cos(9.24 * i + 1.701 * j);
        const mid = (low + high) / 2;
        const g = c.createRadialGradient(s + 0.551, mid, 0.057, s + 0.551, mid, 0.769);
        g.addColorStop(0, 'rgb(157,' + (195 + 23 * wear) + ',109)');
        g.addColorStop(1, 'rgb(122,' + (203 + 21 * wear) + ',147)');
        c.fillStyle = g;
        c.fillRect(s, low, 1.19, high - low);
        c.lineWidth = 0.024;
        c.strokeStyle = '#328dca';
        c.strokeRect(s, low, 1.19, high - low);
        c.fillStyle = '#b2a4c1';
        for (let y = low + 0.042; y < high - 0.014; y += 0.092)
          c.fillRect(s + 0.021, y, 0.023, 0.021);
      }
    }
    c.restore();
  }
  skin.roughnessMap = skin.metalnessMap = skin.bumpMap = texture;
  skin.metalness = 0.246;
  skin.bumpScale = 0.107;
}
