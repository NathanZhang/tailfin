import { Mesh, type Object3D } from 'three/webgpu';

export function isMesh(node: Object3D): node is Mesh {
  return node instanceof Mesh;
}
