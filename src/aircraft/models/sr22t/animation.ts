import * as THREE from 'three/webgpu';
import { AIRCRAFT_MATERIALS, AIRCRAFT_NODES } from '@/config/cirrus-nodes';
import type { AircraftRigUpdateInput } from '../../runtime';
import { bindNavigationLights } from '../../navigation-lights';

interface ArticulatedNodeRef {
  readonly object: THREE.Object3D;
  readonly restRotation: THREE.Euler;
}

export function bindCirrusControls(root: THREE.Object3D) {
  const lights = bindNavigationLights(root);
  const articulatedNodes = new Map<string, ArticulatedNodeRef>();
  let propBlurMaterial: THREE.MeshStandardMaterial | null = null;
  const propBladeMaterials: THREE.MeshStandardMaterial[] = [];
  let propAngleRad = 0;
  let propBlurAngleRad = 0;

  const trackedNodeNames = new Set<string>([
    AIRCRAFT_NODES.Prop_Hub,
    AIRCRAFT_NODES.Prop_BlurDisk,
    AIRCRAFT_NODES.Aileron_L,
    AIRCRAFT_NODES.Aileron_R,
    AIRCRAFT_NODES.Elevator,
    AIRCRAFT_NODES.Rudder,
    AIRCRAFT_NODES.Flap_L,
    AIRCRAFT_NODES.Flap_R,
    AIRCRAFT_NODES.Yoke_L,
    AIRCRAFT_NODES.Yoke_R,
    AIRCRAFT_NODES.Throttle_Lever,
  ]);
  root.traverse((obj) => {
    if (trackedNodeNames.has(obj.name)) {
      articulatedNodes.set(obj.name, {
        object: obj,
        restRotation: obj.rotation.clone(),
      });
    }

    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;

        if (
          obj.name === AIRCRAFT_NODES.Prop_BlurDisk ||
          mat.name === AIRCRAFT_MATERIALS.Mat_PropBlur
        ) {
          propBlurMaterial = mat;
          mat.transparent = true;
          mat.depthWrite = false;
        } else if (
          mat.name === AIRCRAFT_MATERIALS.Mat_PropBlade ||
          mat.name === AIRCRAFT_MATERIALS.Mat_PropTip
        ) {
          mat.transparent = true;
          mat.depthWrite = false;
          if (!propBladeMaterials.includes(mat)) {
            propBladeMaterials.push(mat);
          }
        }
      }
    }
  });

  return function update(input: AircraftRigUpdateInput) {
    lights(input);
    const {
      dt,
      cameraMode,
      rpm,
      throttle,
      flapsActual,
      aileronDeflection,
      elevatorDeflection,
      rudderDeflection,
    } = input;

    const propOmega = (rpm / 60) * Math.PI * 2;
    propAngleRad = (propAngleRad + propOmega * dt) % (Math.PI * 2);
    propBlurAngleRad = (propBlurAngleRad + propOmega * 0.21 * dt) % (Math.PI * 2);

    const propHub = articulatedNodes.get(AIRCRAFT_NODES.Prop_Hub);
    if (propHub) {
      propHub.object.rotation.set(
        propHub.restRotation.x,
        propHub.restRotation.y,
        propHub.restRotation.z + propAngleRad,
      );
    }

    const propBlur = articulatedNodes.get(AIRCRAFT_NODES.Prop_BlurDisk);
    const rpmNorm = THREE.MathUtils.clamp((rpm - 800) / 1750, 0, 1);

    const bladeFade = THREE.MathUtils.clamp((rpm - 900) / 650, 0, 1);
    const minBladeOpacity = cameraMode === 'cockpit' ? 0.006 : 0.025;
    const bladeOpacity = 1.0 - bladeFade * (1.0 - minBladeOpacity);
    for (let i = 0; i < propBladeMaterials.length; i += 1) {
      const mat = propBladeMaterials[i];
      if (mat) {
        mat.opacity = bladeOpacity;
      }
    }

    if (propBlur) {
      propBlur.object.rotation.set(
        propBlur.restRotation.x,
        propBlur.restRotation.y,
        propBlur.restRotation.z - propBlurAngleRad,
      );
      if (propBlurMaterial) {
        const maxOpacity = cameraMode === 'cockpit' ? 0.31 : 0.78;
        propBlurMaterial.opacity = bladeFade * (0.22 + rpmNorm * (maxOpacity - 0.22));
      }
    }

    const aileronL = articulatedNodes.get(AIRCRAFT_NODES.Aileron_L);
    if (aileronL) {
      aileronL.object.rotation.x = aileronL.restRotation.x - aileronDeflection * 0.34;
    }
    const aileronR = articulatedNodes.get(AIRCRAFT_NODES.Aileron_R);
    if (aileronR) {
      aileronR.object.rotation.x = aileronR.restRotation.x + aileronDeflection * 0.34;
    }

    const elevator = articulatedNodes.get(AIRCRAFT_NODES.Elevator);
    if (elevator) {
      elevator.object.rotation.x = elevator.restRotation.x - elevatorDeflection * 0.18;
    }

    const rudder = articulatedNodes.get(AIRCRAFT_NODES.Rudder);
    if (rudder) {
      rudder.object.rotation.y = rudder.restRotation.y - rudderDeflection * 0.32;
    }

    const flapAngle = flapsActual * 0.56;
    const flapL = articulatedNodes.get(AIRCRAFT_NODES.Flap_L);
    if (flapL) {
      flapL.object.rotation.x = flapL.restRotation.x - flapAngle;
    }
    const flapR = articulatedNodes.get(AIRCRAFT_NODES.Flap_R);
    if (flapR) {
      flapR.object.rotation.x = flapR.restRotation.x - flapAngle;
    }

    const yokeRoll = -aileronDeflection * 0.42;
    const yokePitch = elevatorDeflection * 0.1;
    const yokeL = articulatedNodes.get(AIRCRAFT_NODES.Yoke_L);
    if (yokeL) {
      yokeL.object.rotation.set(
        yokeL.restRotation.x + yokePitch,
        yokeL.restRotation.y,
        yokeL.restRotation.z + yokeRoll,
      );
    }
    const yokeR = articulatedNodes.get(AIRCRAFT_NODES.Yoke_R);
    if (yokeR) {
      yokeR.object.rotation.set(
        yokeR.restRotation.x + yokePitch,
        yokeR.restRotation.y,
        yokeR.restRotation.z + yokeRoll,
      );
    }

    const throttleLever = articulatedNodes.get(AIRCRAFT_NODES.Throttle_Lever);
    if (throttleLever) {
      throttleLever.object.rotation.x = throttleLever.restRotation.x - (throttle - 0.5) * 0.72;
    }
  };
}
