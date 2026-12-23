import * as THREE from 'three/webgpu';
import type { AircraftRigUpdateInput } from './runtime';
import { bindNavigationLights } from './navigation-lights';

type Stroke = (retracted: number) => void;

export function bindJetControls(
  root: THREE.Object3D,
  bindLeg: (part: THREE.Object3D) => Stroke | undefined,
) {
  const lights = bindNavigationLights(root);
  const rotors: THREE.Object3D[] = [];
  const surfaces: { part: THREE.Object3D; axis: THREE.Vector3 }[] = [];
  const gearLegs: { part: THREE.Object3D; move: (retracted: number) => void }[] = [];
  const doors: { part: THREE.Object3D; axis: THREE.Vector3; swing: number; leg: boolean }[] = [];
  let propAngleRad = 0;
  let lastGear: number | undefined;

  root.traverse((obj) => {
    if (obj.name.startsWith('Rotor_')) rotors.push(obj);
    const move = bindLeg(obj);
    if (move) gearLegs.push({ part: obj, move });
    const { doorAxis, doorSwing, legDoor } = obj.userData;
    if (Array.isArray(doorAxis) && typeof doorSwing === 'number' && typeof legDoor === 'boolean') {
      doors.push({
        part: obj,
        axis: new THREE.Vector3().fromArray(doorAxis).normalize(),
        swing: doorSwing,
        leg: legDoor,
      });
    }
    if (Array.isArray(obj.userData['hinge']))
      surfaces.push({
        part: obj,
        axis: new THREE.Vector3().fromArray(obj.userData['hinge']).normalize(),
      });
  });
  return function update(input: AircraftRigUpdateInput) {
    lights(input);
    const {
      rpm,
      dt,
      flapsActual,
      aileronDeflection,
      elevatorDeflection,
      rudderDeflection,
      gearActual,
    } = input;
    propAngleRad = (propAngleRad + (rpm / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
    for (const rotor of rotors) rotor.rotation.z = propAngleRad;
    if (lastGear !== gearActual) {
      lastGear = gearActual;
      const opening = THREE.MathUtils.smoothstep(gearActual, 0, 0.2);
      const extended = THREE.MathUtils.smoothstep(gearActual, 0.2, 0.8);
      const closing = THREE.MathUtils.smoothstep(gearActual, 0.8, 1);
      for (const door of doors) {
        const open = door.leg ? opening : opening - closing;
        door.part.quaternion.setFromAxisAngle(door.axis, door.swing * open);
      }
      for (const leg of gearLegs) {
        leg.move(1 - extended);
        leg.part.visible = opening > 0;
      }
    }
    for (const { part, axis } of surfaces) {
      const direction = Math.sign(axis.x);
      const angle = part.name.startsWith('JetFlap')
        ? flapsActual * 0.48 * direction
        : part.name.startsWith('JetRoll')
          ? -aileronDeflection * 0.26
          : part.name.startsWith('JetPitch')
            ? -direction * elevatorDeflection * 0.27
            : -rudderDeflection * 0.29;
      part.quaternion.setFromAxisAngle(axis, angle);
    }
  };
}
