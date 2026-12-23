import { withBaseUrl } from '@engine/core/asset-url';
import type { DisposableBag } from '@engine/core/disposable';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import * as THREE from 'three/webgpu';
import { disposeObject3D } from './dispose';

export interface LoadedGLB {
  readonly scene: THREE.Group;
  readonly animations: readonly THREE.AnimationClip[];
  readonly gltf: GLTF;
  readonly byName: ReadonlyMap<string, THREE.Object3D>;
  getNode(name: string): THREE.Object3D | undefined;
}
let sharedDracoLoader: DRACOLoader | null = null;
function getSharedDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    const loader = new DRACOLoader();
    if (typeof WebAssembly === 'object') {
      loader.setDecoderPath(DRACO_GLTF_CONFIG);
    }
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    loader.setWorkerLimit(Math.max(2, Math.min(4, Math.floor(cores / 2))));
    sharedDracoLoader = loader;
  }
  return sharedDracoLoader;
}

export function yieldToMain(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    const frame = requestAnimationFrame(() => {
      clearTimeout(fallback);
      resolve();
    });
    const fallback = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve();
    }, 250);
  });
}

export async function precompileSceneAsync(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  disposables?: DisposableBag,
  renderTarget?: THREE.RenderTarget | null,
): Promise<void> {
  if (disposables?.isDisposed) return;
  await yieldToMain();
  if (disposables?.isDisposed) return;
  const previousTarget = renderTarget !== undefined ? renderer.getRenderTarget() : undefined;
  try {
    if (renderTarget !== undefined) {
      renderer.setRenderTarget(renderTarget);
    }
    await renderer.compileAsync(scene, camera);
  } catch (error) {
    console.warn('[assetLoader] compileAsync fallback:', error);
  } finally {
    if (renderTarget !== undefined) {
      renderer.setRenderTarget(previousTarget ?? null);
    }
  }
}

export async function loadCompressedGLB(
  url: string,
  disposables: DisposableBag,
  onProgress?: (ratio: number) => void,
): Promise<LoadedGLB> {
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');
  loader.setDRACOLoader(getSharedDracoLoader());
  loader.setMeshoptDecoder(MeshoptDecoder);

  const gltf = await loader.loadAsync(withBaseUrl(url), (event) => {
    if (onProgress && event.lengthComputable && event.total > 0) {
      onProgress(Math.min(1, Math.max(0, event.loaded / event.total)));
    }
  });

  if (disposables.isDisposed) {
    disposeObject3D(gltf.scene);
  } else {
    disposables.add(() => {
      disposeObject3D(gltf.scene);
    });
  }

  const byName = new Map<string, THREE.Object3D>();
  gltf.scene.traverse((obj) => {
    if (obj.name) {
      byName.set(obj.name, obj);
    }
  });

  onProgress?.(1);

  return {
    scene: gltf.scene,
    animations: gltf.animations,
    gltf,
    byName,
    getNode: (name) => byName.get(name),
  };
}
