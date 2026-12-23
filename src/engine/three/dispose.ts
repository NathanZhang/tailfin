import * as THREE from 'three';

function isTexture(value: unknown): value is THREE.Texture {
  return value instanceof THREE.Texture;
}

export function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const value = record[key];
    if (isTexture(value)) {
      value.dispose();
    }
  }

  if (material instanceof THREE.ShaderMaterial && material.uniforms) {
    for (const uniform of Object.values(material.uniforms)) {
      if (isTexture(uniform.value)) {
        uniform.value.dispose();
      } else if (Array.isArray(uniform.value)) {
        for (const item of uniform.value) {
          if (isTexture(item)) item.dispose();
        }
      }
    }
  }

  material.dispose();
}

export function disposeObject3D(root: THREE.Object3D): void {
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh && !skeletons.has(obj.skeleton)) {
      skeletons.add(obj.skeleton);
      obj.skeleton.dispose();
    }
    if ('geometry' in obj && obj.geometry instanceof THREE.BufferGeometry) {
      obj.geometry.dispose();
    }

    if ('material' in obj && obj.material) {
      const mat = obj.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) {
        for (const item of mat) {
          disposeMaterial(item);
        }
      } else {
        disposeMaterial(mat);
      }
    }
  });
}

export function disposeThreeRuntime(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  disposeObject3D(scene);

  if (isTexture(scene.environment)) {
    scene.environment.dispose();
  }
  if (isTexture(scene.background)) {
    scene.background.dispose();
  }

  scene.clear();
  renderer.renderLists.dispose();
  renderer.dispose();
}
