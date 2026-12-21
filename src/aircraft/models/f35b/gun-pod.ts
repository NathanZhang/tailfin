import * as THREE from 'three/webgpu';
import { MUZZLE } from './cannon';

// Local metres. The lower lift-fan doors end at z=-1.68 and the aft
// engine doors start at +3.54. The centreline skin sits near y=-1.06.
export function createGunPod() {
  const pod = new THREE.Group();
  pod.name = 'GPU-9A';
  const skin = new THREE.MeshStandardMaterial({
    color: 0x525760,
    roughness: 0.58,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });
  const rim = new THREE.MeshStandardMaterial({ color: 0x343940, metalness: 0.7, roughness: 0.46 });
  const bore = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.86 });
  const positions: number[] = [];
  const indices: number[] = [];
  const sections = [
    // station, half-width, bottom of fairing
    [-1.45, 0.15, -1.49],
    [-1.14, 0.31, -1.56],
    [-0.57, 0.38, -1.61],
    [1.74, 0.38, -1.61],
    [2.35, 0.32, -1.49],
    [3.26, 0.12, -1.12],
  ] as const;
  for (const [z, w, y] of sections) {
    const base = positions.length / 3;
    for (const [x, h] of [
      [-0.74, -0.91],
      [-1, y + 0.19],
      [-0.59, y],
      [0.59, y],
      [1, y + 0.19],
      [0.74, -0.91],
    ] as const) {
      positions.push(x * w, h, z);
    }
    if (base === 0) continue;
    for (let i = base; i < base + 5; i++) indices.push(i - 6, i - 5, i, i, i - 5, i + 1);
  }
  for (const base of [0, positions.length / 3 - 6]) {
    for (let i = 1; i < 5; i++) indices.push(base, base + i, base + i + 1);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shell.setIndex(indices);
  const facets = shell.toNonIndexed();
  shell.dispose();
  facets.computeVertexNormals();
  pod.add(new THREE.Mesh(facets, skin));
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.109, 0.124, 0.14, 12), rim);
  collar.rotation.x = -Math.PI / 2;
  collar.position.copy(MUZZLE);
  collar.position.z += 0.07;
  const opening = new THREE.Mesh(new THREE.CircleGeometry(0.085, 16), bore);
  opening.rotation.y = Math.PI;
  opening.position.copy(MUZZLE);
  opening.position.z -= 0.001;
  pod.add(collar, opening);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.125, 0.045), bore);
      vent.position.set(side * 0.368, -1.35, -0.45 + i * 0.085);
      vent.rotation.z = side * 0.24;
      vent.rotation.x = -0.25;
      pod.add(vent);
    }
  }
  return pod;
}
