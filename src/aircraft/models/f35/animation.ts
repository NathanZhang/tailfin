import type * as THREE from 'three/webgpu';
import type { AircraftRigUpdateInput } from '../../runtime';

export function setFighterGear(root: THREE.Object3D, down: boolean) {
  const up = root.getObjectByName('GearUp');
  const gear = root.getObjectByName('GearDown');
  const light = root.getObjectByName('LandingLight');
  if (up) up.visible = !down;
  if (gear) gear.visible = down;
  if (light) light.visible = down;
}

export function bindFighterControls(root: THREE.Object3D) {
  // The supplied asset has separate complete gear poses, without hinges or animation clips.
  const cockpit = bindCockpitControls(root);
  return (input: AircraftRigUpdateInput) => {
    setFighterGear(root, input.gearActual >= 0.5);
    cockpit(input);
  };
}

// The exported pivots use aircraft axes. Positive pitch pulls the grip aft,
// right bank pushes it right, and the throttle carriage slides forward.
export function bindCockpitControls(root: THREE.Object3D) {
  const stick = root.getObjectByName('Pivot_Stick');
  const slider = root.getObjectByName('Pivot_Throttle');
  const handle = root.getObjectByName('Pivot_GearHandle');
  // Unrendered actors can have an empty rig while control is changing hands.
  const idle = slider?.position.z ?? 0;
  return ({
    elevatorDeflection,
    aileronDeflection,
    throttle,
    gearActual,
  }: AircraftRigUpdateInput) => {
    stick?.rotation.set(elevatorDeflection * 0.105, 0, -aileronDeflection * 0.105);
    if (slider) slider.position.z = idle - 0.15 * throttle;
    if (handle) handle.rotation.x = (gearActual - 0.5) * 1.04;
  };
}
