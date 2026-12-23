import { cockpitSeat } from '../../cockpit-seat';
import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { createG1000Avionics } from '@/avionics/g1000-system';
import { ASSET_BASE } from '@/config/constants';
import type { CameraMode } from '@/contracts';
import { configureAircraftMaterials, type ConfiguredAircraftMaterials } from './materials';
import { loadWebPTexture } from '../../texture-loader';
import { isMesh } from '../../mesh';
import type { Airframe, AssemblyContext } from '../../runtime';
import { cirrusRig, prepareCirrusWings } from './paint';

function applyAircraftWetnessAndCanopyLook(
  materials: ConfiguredAircraftMaterials,
  cameraMode: CameraMode,
  rainWetness: number,
  sunElevation: number,
): void {
  const isInside = cameraMode === 'cockpit';
  const daylight = THREE.MathUtils.smoothstep(sunElevation, -5, 18) * (1 - 0.25 * rainWetness);
  for (const mat of materials.displays) {
    mat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 1.19, daylight);
  }
  materials.panelBounce.intensity = THREE.MathUtils.lerp(0.009, 0.042, daylight);
  materials.mapLight.intensity = 0.68 * (1 - THREE.MathUtils.smoothstep(sunElevation, -6, 5));
  for (const mat of materials.backlights) {
    mat.emissiveIntensity = THREE.MathUtils.lerp(0.22, 0.54, daylight);
  }
  for (const glass of materials.canopyGlassMaterials) {
    glass.opacity = isInside ? 0.055 : 0.39 + rainWetness * 0.065;
    glass.roughness = 0.078 + rainWetness * 0.085;
    glass.envMapIntensity = isInside ? 0.21 : 0.82;
  }

  for (const mat of materials.fuselagePaintMaterials) {
    mat.roughness = THREE.MathUtils.lerp(1, 0.75, rainWetness);
    if (mat instanceof THREE.MeshPhysicalMaterial) {
      mat.clearcoatRoughness = THREE.MathUtils.lerp(0.17, 0.065, rainWetness);
    }
  }
}

function preparePreview(model: THREE.Object3D, bag: DisposableBag) {
  model.traverse((obj) => {
    if (!isMesh(obj)) return;
    if (!Array.isArray(obj.material) && obj.material.name === 'Mat_PropBlur') obj.visible = false;
    if (!Array.isArray(obj.material) && obj.material.name === 'Mat_PropBlade') {
      const blade = bag.track(obj.material.clone());
      blade.opacity = 1;
      blade.depthWrite = true;
      blade.transparent = false;
      obj.material = blade;
    }
  });
}

export async function assemble(context: AssemblyContext<'sr22t'>): Promise<Airframe> {
  const {
    card,
    bag,
    loadModel,
    params,
    sampleElevation,
    sampleCloudDensity,
    getSatelliteMapSource,
  } = context;
  const { textures } = card.assets;
  const color = (file: string) =>
    loadWebPTexture(ASSET_BASE + '/' + file, THREE.SRGBColorSpace, bag);
  const data = (file: string) => loadWebPTexture(ASSET_BASE + '/' + file, THREE.NoColorSpace, bag);
  const loadCockpit = () =>
    Promise.all([
      color(textures.cockpitColor),
      data(textures.cockpitNormal),
      data(textures.cockpitArm),
    ]);

  const [{ scene: root }, fuselageColor, fuselageNormal, fuselageArm, propBlur, cockpit] =
    await Promise.all([
      loadModel(),
      color(textures.fuselageColor),
      data(textures.fuselageNormal),
      data(textures.fuselageArm),
      color(textures.propBlur),
      params.cameraMode === 'cockpit' ? loadCockpit() : null,
    ]);
  if (bag.isDisposed) throw new Error('Flight closed during cockpit texture load');
  const avionics = bag.track(
    createG1000Avionics({
      isAutopilotActive: () => params.autopilot,
      sampleCloudDensity,
      sampleElevation,
    }),
  );
  const { pfdTexture, mfdTexture, instrumentFaces } = avionics;
  for (const screen of [pfdTexture, mfdTexture]) {
    screen.flipY = false;
    screen.needsUpdate = true;
  }
  const materials = configureAircraftMaterials(
    root,
    {
      fuselageColor,
      fuselageNormal,
      fuselageArm,
      propBlur,
      cockpitColor: cockpit?.[0] ?? null,
      cockpitNormal: cockpit?.[1] ?? null,
      cockpitArm: cockpit?.[2] ?? null,
      pfdTexture,
      mfdTexture,
    },
    bag,
  );
  if (!cockpit) {
    void loadCockpit()
      .then((maps) => {
        if (!bag.isDisposed) materials.cockpitAtlas.update(...maps);
      })
      .catch(() => {});
  }
  prepareCirrusWings(root, bag);
  root.add(instrumentFaces);
  materials.displays.push(instrumentFaces.material);
  return {
    root,
    seat: cockpitSeat(root, 'cirrus'),
    exterior: root,
    rig: cirrusRig(fuselageColor.image as CanvasImageSource, card.model),
    preparePreview,
    activate() {
      const source = getSatelliteMapSource();
      if (source) avionics.setSatelliteMapSource?.(source);
    },
    update(telemetry, dt, elapsed, wetness, rain) {
      applyAircraftWetnessAndCanopyLook(
        materials,
        params.cameraMode,
        Math.min(wetness, rain * 1.5),
        params.sunElevation,
      );
      avionics.update(dt, elapsed, telemetry, params.cameraMode === 'cockpit');
    },
  };
}
