import * as THREE from 'three/webgpu';
import type { AircraftRigUpdateInput } from '@/aircraft/runtime';

type Face = { triangle: THREE.Triangle; box: THREE.Box3 };
const cachedFaces = new WeakMap<THREE.BufferGeometry, Face[]>();

function faces(geometry: THREE.BufferGeometry) {
  const cached = cachedFaces.get(geometry);
  if (cached) return cached;
  const position = geometry.getAttribute('position');
  const count = geometry.index?.count ?? position.count;
  const vertex = (i: number) => geometry.index?.getX(i) ?? i;
  const result: Face[] = [];
  for (let i = 0; i < count; i += 3) {
    const triangle = new THREE.Triangle().setFromAttributeAndIndices(
      position,
      vertex(i),
      vertex(i + 1),
      vertex(i + 2),
    );
    const box = new THREE.Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
    result.push({ triangle, box });
  }
  cachedFaces.set(geometry, result);
  return result;
}

function pierces(edges: THREE.Triangle, face: THREE.Triangle) {
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  function cuts(a: THREE.Vector3, b: THREE.Vector3) {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a).normalize();
    return (
      ray.intersectTriangle(face.a, face.b, face.c, false, hit) !== null &&
      a.distanceToSquared(hit) <= a.distanceToSquared(b)
    );
  }
  return cuts(edges.a, edges.b) || cuts(edges.b, edges.c) || cuts(edges.c, edges.a);
}

export function intersects(moving: THREE.Mesh, part: THREE.Mesh) {
  const local = moving.matrixWorld.clone().invert().multiply(part.matrixWorld);
  const bounds = moving.geometry.boundingBox!;
  const inPart = bounds.clone().applyMatrix4(local.clone().invert());
  if (!inPart.intersectsBox(part.geometry.boundingBox!)) return false;
  const panel = new THREE.Triangle();
  const panelBox = new THREE.Box3();
  return faces(part.geometry).some(({ triangle, box }) => {
    if (!inPart.intersectsBox(box)) return false;
    panel.copy(triangle);
    panel.a.applyMatrix4(local);
    panel.b.applyMatrix4(local);
    panel.c.applyMatrix4(local);
    if (!bounds.intersectsTriangle(panel)) return false;
    panelBox.makeEmpty().expandByPoint(panel.a).expandByPoint(panel.b).expandByPoint(panel.c);
    return faces(moving.geometry).some(
      ({ triangle: face, box: faceBox }) =>
        faceBox.intersectsBox(panelBox) && (pierces(face, panel) || pierces(panel, face)),
    );
  });
}

export function meshes(root: THREE.Object3D) {
  const parts = root.getObjectsByProperty('isMesh', true) as THREE.Mesh[];
  for (const part of parts) part.geometry.computeBoundingBox();
  return parts;
}

export const materialName = (mesh: THREE.Mesh) =>
  Array.isArray(mesh.material) ? '' : mesh.material.name;

export function gearIntersections(
  scene: THREE.Object3D,
  drive: (input: AircraftRigUpdateInput) => void,
  hull: THREE.Mesh[],
  tires: THREE.Mesh[],
) {
  const hits = new Set<string>();
  for (let i = 0; i <= 64; i++) {
    const gear = i / 64;
    drive({
      gearActual: gear,
      dt: 0,
      elapsed: 0,
      rpm: 0,
      throttle: 0,
      flapsActual: 0,
      aileronDeflection: 0,
      elevatorDeflection: 0,
      rudderDeflection: 0,
      weather: 'sky-clear',
      cameraMode: 'chase',
    });
    scene.updateMatrixWorld(true);
    for (const tire of tires) {
      for (const part of hull) {
        if (intersects(tire, part))
          hits.add([tire.parent?.name, part.parent?.name, materialName(part), gear].join(' / '));
      }
    }
  }

  return [...hits];
}
