import type { DisposableBag } from '@engine/core/disposable';
import {
  abs,
  clamp,
  color,
  dot,
  float,
  materialOpacity,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  smoothstep,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { isMesh } from '../../mesh';
import { AIRCRAFT_MATERIALS, AIRCRAFT_NODES } from '@/config/cirrus-nodes';
import {
  createCockpitAtlasHandle,
  createCockpitSurfaceMaterial,
  ensureBrushedMetalTangents,
  type CockpitAtlasHandle,
  type CockpitSurfaceKind,
} from './cockpit-surface-materials';

function isMeshStandard(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  return mat instanceof THREE.MeshStandardMaterial;
}

export interface AircraftMaterialTextures {
  fuselageColor: THREE.Texture;
  fuselageNormal: THREE.Texture;
  fuselageArm: THREE.Texture;
  cockpitColor?: THREE.Texture | null;
  cockpitNormal?: THREE.Texture | null;
  cockpitArm?: THREE.Texture | null;
  propBlur: THREE.Texture;
  pfdTexture: THREE.CanvasTexture;
  mfdTexture: THREE.CanvasTexture;
}

export interface ConfiguredAircraftMaterials {
  canopyGlassMaterials: THREE.MeshPhysicalNodeMaterial[];
  displays: THREE.MeshStandardMaterial[];
  backlights: THREE.MeshStandardMaterial[];
  mapLight: THREE.SpotLight;
  panelBounce: THREE.PointLight;
  fuselagePaintMaterials: THREE.MeshStandardMaterial[];
  cockpitPbrMaterials: THREE.MeshPhysicalNodeMaterial[];
  cockpitAtlas: CockpitAtlasHandle;
}

function isOwnedByNode(mesh: THREE.Mesh, nodeName: string): boolean {
  return (
    mesh.name === nodeName || mesh.parent?.name === nodeName || mesh.name.startsWith(`${nodeName}_`)
  );
}

function resolveCockpitSurfaceKind(matName: string, mesh: THREE.Mesh): CockpitSurfaceKind | null {
  if (matName === AIRCRAFT_MATERIALS.Mat_CockpitPanel) return 'carbon';
  if (matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal) return 'metal';
  if (matName === AIRCRAFT_MATERIALS.Mat_CockpitLeather) {
    if (isOwnedByNode(mesh, AIRCRAFT_NODES.Fuselage_Body)) return 'hull-leather';
    if (isOwnedByNode(mesh, 'Cockpit_Interior')) return 'interior-leather';
    return 'trim-leather';
  }
  return null;
}

function computeScaleRelativeToRoot(obj: THREE.Object3D, root: THREE.Object3D): THREE.Vector3 {
  const scale = new THREE.Vector3(1, 1, 1);
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== root) {
    scale.multiply(cur.scale);
    cur = cur.parent;
  }
  return scale;
}

function createCanopyGlass(): THREE.MeshPhysicalNodeMaterial {
  const glass = new THREE.MeshPhysicalNodeMaterial({
    name: AIRCRAFT_MATERIALS.Mat_CanopyGlass,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    opacity: 0.36,
    ior: 1.49,
    roughness: 0.078,
    metalness: 0,
    envMapIntensity: 0.82,
  });
  const incidence = clamp(abs(dot(normalView, positionViewDirection)), float(0), float(1));
  const grazing = pow(incidence.oneMinus(), float(4));
  const tint = smoothstep(float(0.59), float(0.79), positionLocal.y);
  glass.colorNode = mix(color(0x1e3544), color(0x0b2330), tint);
  const absorption = materialOpacity.mul(tint.mul(0.54).add(1));
  glass.opacityNode = mix(absorption, float(0.86), grazing);
  return glass;
}

export function configureAircraftMaterials(
  aircraftRoot: THREE.Object3D,
  textures: AircraftMaterialTextures,
  disposables?: DisposableBag,
): ConfiguredAircraftMaterials {
  const canopyGlassMaterials: THREE.MeshPhysicalNodeMaterial[] = [];
  const displays: THREE.MeshStandardMaterial[] = [];
  const backlights: THREE.MeshStandardMaterial[] = [];
  const fuselagePaintMaterials: THREE.MeshStandardMaterial[] = [];
  const cockpitPbrMaterials: THREE.MeshPhysicalNodeMaterial[] = [];
  const cockpitAtlas = createCockpitAtlasHandle(textures);
  disposables?.add(() => cockpitAtlas.dispose());

  const cabinChrome = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const cockpitMaterialCache = new Map<string, THREE.MeshPhysicalNodeMaterial>();
  const replacedOriginals = new Set<THREE.Material>();
  const processed = new Set<THREE.Material>();

  const noShadowNodes = new Set<string>([
    AIRCRAFT_NODES.Canopy_Glass,
    AIRCRAFT_NODES.Prop_Hub,
    AIRCRAFT_NODES.Prop_BlurDisk,
    AIRCRAFT_NODES.MFD_PFD_Screen,
    AIRCRAFT_NODES.MFD_Nav_Screen,
    AIRCRAFT_NODES.NavLight_Port,
    AIRCRAFT_NODES.NavLight_Stbd,
    AIRCRAFT_NODES.NavLight_Tail,
    AIRCRAFT_NODES.LandingLight_L,
    AIRCRAFT_NODES.LandingLight_R,
  ]);

  aircraftRoot.traverse((obj) => {
    if (!isMesh(obj)) return;

    const disableShadow = noShadowNodes.has(obj.name) || noShadowNodes.has(obj.parent?.name ?? '');
    obj.castShadow = !disableShadow;
    obj.receiveShadow = !disableShadow;

    if (obj.name === AIRCRAFT_NODES.Canopy_Glass) {
      obj.renderOrder = 12;
    } else if (obj.name === AIRCRAFT_NODES.Prop_BlurDisk) {
      obj.renderOrder = 11;
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let replacedAny = false;
    const nextMats: THREE.Material[] = mats.slice();

    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i];
      if (!mat) continue;

      const surfaceKind = resolveCockpitSurfaceKind(mat.name, obj);
      if (surfaceKind) {
        if (surfaceKind === 'metal') {
          ensureBrushedMetalTangents(obj.geometry);
        }
        const hasVertexColor = Boolean(obj.geometry.getAttribute('color'));
        const relScale = computeScaleRelativeToRoot(obj, aircraftRoot);
        const scaleKey = `${relScale.x.toFixed(4)}:${relScale.y.toFixed(4)}:${relScale.z.toFixed(4)}`;
        const cacheKey = `${surfaceKind}:${hasVertexColor ? 1 : 0}:${scaleKey}`;
        let nodeMat = cockpitMaterialCache.get(cacheKey);
        if (!nodeMat) {
          nodeMat = createCockpitSurfaceMaterial(surfaceKind, cockpitAtlas, {
            hasVertexColor,
            scale: relScale,
            name: `${mat.name}_${surfaceKind}`,
          });
          cockpitMaterialCache.set(cacheKey, nodeMat);
          cockpitPbrMaterials.push(nodeMat);
        }
        nextMats[i] = nodeMat;
        replacedAny = true;
        replacedOriginals.add(mat);
        continue;
      }

      if (!isMeshStandard(mat)) continue;
      if (
        mat.name === AIRCRAFT_MATERIALS.Mat_ChromeMetal &&
        !isOwnedByNode(obj, AIRCRAFT_NODES.Fuselage_Body) &&
        !isOwnedByNode(obj, AIRCRAFT_NODES.Prop_Hub)
      ) {
        let satin = cabinChrome.get(mat);
        if (!satin) {
          satin = mat.clone();
          satin.color.setHex(0xa2a4a6);
          satin.metalness = 0.83;
          satin.roughness = 0.27;
          satin.envMapIntensity = 0.72;
          cabinChrome.set(mat, satin);
        }
        nextMats[i] = satin;
        replacedAny = true;
        continue;
      }
      if (processed.has(mat)) continue;
      processed.add(mat);

      const matName = mat.name;

      if (matName === AIRCRAFT_MATERIALS.Mat_FuselagePaint) {
        mat.color.setHex(0xffffff);
        mat.map = textures.fuselageColor;
        mat.normalMap = textures.fuselageNormal;
        mat.normalScale.set(0.63, 0.63);
        mat.aoMap = textures.fuselageArm;
        mat.aoMapIntensity = 0.86;
        mat.roughnessMap = textures.fuselageArm;
        mat.metalnessMap = textures.fuselageArm;
        mat.roughness = 1.0;
        mat.metalness = 1.0;
        mat.envMapIntensity = 1.0;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.8;
          mat.clearcoatRoughness = 0.17;
        }
        mat.needsUpdate = true;
        fuselagePaintMaterials.push(mat);
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_PropBlade ||
        matName === AIRCRAFT_MATERIALS.Mat_PropTip
      ) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = 0.14;
        mat.envMapIntensity = 0.72;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_PropBlur ||
        obj.name === AIRCRAFT_NODES.Prop_BlurDisk
      ) {
        mat.color.setHex(0xd0d8e0);
        mat.map = textures.propBlur;
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = 0.84;
        mat.roughness = 0.25;
        mat.metalness = 0.08;
        mat.side = THREE.DoubleSide;
        mat.vertexColors = false;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CanopyGlass ||
        obj.name === AIRCRAFT_NODES.Canopy_Glass
      ) {
        const glass = createCanopyGlass();
        nextMats[i] = glass;
        replacedAny = true;
        replacedOriginals.add(mat);
        canopyGlassMaterials.push(glass);
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CockpitScreenPFD ||
        matName === AIRCRAFT_MATERIALS.Mat_CockpitScreenMFD ||
        obj.name === AIRCRAFT_NODES.MFD_PFD_Screen ||
        obj.name === AIRCRAFT_NODES.MFD_Nav_Screen
      ) {
        const isPfd =
          matName === AIRCRAFT_MATERIALS.Mat_CockpitScreenPFD ||
          obj.name === AIRCRAFT_NODES.MFD_PFD_Screen;
        mat.color.setHex(0x080b11);
        mat.map = null;
        mat.emissive.setHex(0xffffff);
        mat.emissiveMap = isPfd ? textures.pfdTexture : textures.mfdTexture;
        mat.roughness = 0.29;
        mat.metalness = 0;
        mat.envMapIntensity = 0.16;
        mat.vertexColors = false;
        mat.needsUpdate = true;
        displays.push(mat);
      } else if (matName === AIRCRAFT_MATERIALS.Mat_CockpitBacklight) {
        backlights.push(mat);
        mat.envMapIntensity = 0.25;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_RubberTire) {
        mat.roughness = Math.max(0.82, mat.roughness || 0.88);
        mat.metalness = Math.min(0.05, mat.metalness || 0.0);
        mat.envMapIntensity = 0.32;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_ExhaustMetal) {
        mat.envMapIntensity = 1.25;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_ChromeMetal) {
        mat.envMapIntensity = 1.45;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_FuselageCarbon) {
        mat.envMapIntensity = 0.98;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_NavRed ||
        matName === AIRCRAFT_MATERIALS.Mat_NavGreen ||
        matName === AIRCRAFT_MATERIALS.Mat_NavWhite ||
        matName === AIRCRAFT_MATERIALS.Mat_LandingBeam
      ) {
        mat.emissiveIntensity = Math.max(1.4, mat.emissiveIntensity || 1.55);
        mat.needsUpdate = true;
      }
    }

    if (replacedAny) {
      obj.material = Array.isArray(obj.material) ? nextMats : (nextMats[0] ?? obj.material);
    }
  });

  for (const oldMat of replacedOriginals) {
    oldMat.dispose();
  }

  const mapLight = new THREE.SpotLight(0xffddba, 0, 1.48, 0.92, 0.76, 2);
  mapLight.position.set(-0.048, 0.776, -0.34);
  mapLight.target.position.set(-0.05, 0.04, -0.87);
  mapLight.name = 'OverheadMapLight';
  const panelBounce = new THREE.PointLight(0xb8d7ff, 0.02, 0.86, 2);
  panelBounce.position.set(-0.07, 0.08, -0.51);
  panelBounce.name = 'FlightDisplayBounce';
  aircraftRoot.add(mapLight, mapLight.target, panelBounce);
  disposables?.add(() => panelBounce.dispose());
  disposables?.add(() => mapLight.dispose());
  return {
    mapLight,
    panelBounce,
    canopyGlassMaterials,
    displays,
    backlights,
    fuselagePaintMaterials,
    cockpitPbrMaterials,
    cockpitAtlas,
  };
}
