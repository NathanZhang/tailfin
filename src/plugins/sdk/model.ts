import { Bone, Mesh, SkinnedMesh, type Object3D } from 'three/webgpu';
import type { Model } from './index';

function isBone(node: Object3D | undefined): node is Bone {
  return node instanceof Bone;
}

export function joint(model: Model, name: string) {
  const bone = model.byName.get(name);
  if (!isBone(bone)) throw new Error('Missing joint ' + name);
  return bone;
}

export function prepareSkin(root: Object3D) {
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = node.receiveShadow = true;
    if (node instanceof SkinnedMesh) node.frustumCulled = false;
  });
}
