import * as THREE from 'three/webgpu';
import { STOVL_NOZZLE } from '@/config/flight-profiles';
import { bindCockpitControls } from '../f35/animation';
import type { AircraftRigUpdateInput } from '../../runtime';

const DEG = Math.PI / 180;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const REST_QUAT_KEY = 'f35bRestQuat';
const REST_POS_KEY = 'f35bRestPos';

interface PivotBinding {
  readonly node: THREE.Object3D;
  readonly rest: THREE.Quaternion;
  readonly restPos: THREE.Vector3;
}

const pivotCache = new WeakMap<THREE.Object3D, Map<string, PivotBinding>>();

function getRestQuaternion(node: THREE.Object3D): THREE.Quaternion {
  const saved: unknown = node.userData[REST_QUAT_KEY];
  if (Array.isArray(saved) && saved.length === 4 && saved.every(Number.isFinite)) {
    return new THREE.Quaternion().fromArray(saved as number[]);
  }
  const rest = node.quaternion.clone();
  node.userData[REST_QUAT_KEY] = [rest.x, rest.y, rest.z, rest.w];
  return rest;
}

function getRestPosition(node: THREE.Object3D): THREE.Vector3 {
  const saved: unknown = node.userData[REST_POS_KEY];
  if (Array.isArray(saved) && saved.length === 3 && saved.every(Number.isFinite)) {
    return new THREE.Vector3().fromArray(saved as number[]);
  }
  const restPos = node.position.clone();
  node.userData[REST_POS_KEY] = [restPos.x, restPos.y, restPos.z];
  return restPos;
}

function getPivots(root: THREE.Object3D): Map<string, PivotBinding> {
  let map = pivotCache.get(root);
  if (map) return map;
  map = new Map();
  root.traverse((node) => {
    if (node.name.startsWith('Pivot_') || node.name.startsWith('Rotor_')) {
      map.set(node.name, {
        node,
        rest: getRestQuaternion(node),
        restPos: getRestPosition(node),
      });
    }
  });
  pivotCache.set(root, map);
  return map;
}

const tempQuat = new THREE.Quaternion();
const tempQuat2 = new THREE.Quaternion();
const tempQuat3 = new THREE.Quaternion();

function setHingeDeg(pivots: Map<string, PivotBinding>, name: string, deg: number) {
  const binding = pivots.get(name);
  if (!binding) return;
  tempQuat.setFromAxisAngle(AXIS_X, deg * DEG);
  binding.node.quaternion.copy(binding.rest).multiply(tempQuat);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Applies the F-35B STOVL/VTOL conversion pose:
 * - Stage 1 (0.0 -> 0.55): lift fan upper/lower doors, auxiliary intake doors,
 *   aft engine doors, and wing roll-post thrusters open.
 * - Stage 2 (0.35 -> 1.0): 3-bearing swivel nozzle vectors downward to 95 deg.
 * - Lift fan rotor spins continuously while STOVL is active.
 */
export function applyF35BStovl(root: THREE.Object3D, stovl: number, fanAngleRad: number) {
  const pivots = getPivots(root);
  const doors = smoothstep(0.0, 0.55, stovl);
  const nozzle = smoothstep(STOVL_NOZZLE.start, 1.0, stovl);

  setHingeDeg(pivots, 'Pivot_DoorFanTop', 80 * doors);
  setHingeDeg(pivots, 'Pivot_DoorFanL', -100 * doors);
  setHingeDeg(pivots, 'Pivot_DoorFanR', 100 * doors);
  setHingeDeg(pivots, 'Pivot_DoorAuxL', 95 * doors);
  setHingeDeg(pivots, 'Pivot_DoorAuxR', -95 * doors);
  setHingeDeg(pivots, 'Pivot_DoorEngineL', -90 * doors);
  setHingeDeg(pivots, 'Pivot_DoorEngineR', 90 * doors);
  setHingeDeg(pivots, 'Pivot_ThrusterL', -95 * doors);
  setHingeDeg(pivots, 'Pivot_ThrusterR', 95 * doors);
  setHingeDeg(pivots, 'Pivot_NozzleSwivel', STOVL_NOZZLE.travelDeg * nozzle);

  const fan = pivots.get('Rotor_LiftFan');
  if (fan) {
    fan.node.visible = stovl > 0.02;
    tempQuat.setFromAxisAngle(AXIS_X, fanAngleRad);
    fan.node.quaternion.copy(fan.rest).multiply(tempQuat);
  }
}

function setMainGearStow(
  pivots: Map<string, PivotBinding>,
  name: string,
  side: -1 | 1,
  retracted: number,
) {
  const binding = pivots.get(name);
  if (!binding) return;
  // Swing forward and inboard into the deeper fuselage wheel well so tire and drag brace stay clear of the thin wing root.
  tempQuat.setFromAxisAngle(AXIS_Y, side * 22 * retracted * DEG);
  tempQuat2.setFromAxisAngle(AXIS_Z, side * 25 * retracted * DEG);
  tempQuat3.setFromAxisAngle(AXIS_X, -86 * retracted * DEG);
  binding.node.quaternion
    .copy(binding.rest)
    .multiply(tempQuat)
    .multiply(tempQuat2)
    .multiply(tempQuat3);
  binding.node.position.set(
    binding.restPos.x - side * 0.55 * retracted,
    binding.restPos.y - 0.38 * retracted,
    binding.restPos.z,
  );
}

export function applyF35BGear(root: THREE.Object3D, gearActual: number) {
  const pivots = getPivots(root);
  const g = Math.max(0, Math.min(1, gearActual));
  // Open all bay doors first, swing legs through the cleared bays, then close the forward main doors behind the extended struts.
  const noseDoor = smoothstep(0.0, 0.26, g);
  const mainDoor1 = g < 0.5 ? smoothstep(0.0, 0.24, g) : 1 - smoothstep(0.86, 1.0, g);
  const mainDoor2 = smoothstep(0.0, 0.26, g);
  const legExtend = smoothstep(0.22, 0.86, g);
  const retracted = 1 - legExtend;

  setHingeDeg(pivots, 'Pivot_DoorNoseL', -90 * noseDoor);
  setHingeDeg(pivots, 'Pivot_DoorNoseR', 90 * noseDoor);
  setHingeDeg(pivots, 'Pivot_DoorMain1L', -90 * mainDoor1);
  setHingeDeg(pivots, 'Pivot_DoorMain1R', 90 * mainDoor1);
  setHingeDeg(pivots, 'Pivot_DoorMain2L', 40 * mainDoor2);
  setHingeDeg(pivots, 'Pivot_DoorMain2R', -40 * mainDoor2);

  setHingeDeg(pivots, 'Pivot_GearNose', 100 * retracted);
  setMainGearStow(pivots, 'Pivot_GearMainL', -1, retracted);
  setMainGearStow(pivots, 'Pivot_GearMainR', 1, retracted);

  const showLegs = g > 0.22;
  for (const name of ['Pivot_GearNose', 'Pivot_GearMainL', 'Pivot_GearMainR']) {
    const binding = pivots.get(name);
    if (binding) binding.node.visible = showLegs;
  }
}

export function bindF35BControls(root: THREE.Object3D) {
  const pivots = getPivots(root);
  const cockpit = bindCockpitControls(root);
  return (input: AircraftRigUpdateInput) => {
    const { flapsActual, aileronDeflection, elevatorDeflection, rudderDeflection, gearActual } =
      input;
    // Flaperons combine roll and flap deflection
    setHingeDeg(pivots, 'Pivot_FlaperonL', -24 * aileronDeflection - 26 * flapsActual);
    setHingeDeg(pivots, 'Pivot_FlaperonR', -24 * aileronDeflection + 26 * flapsActual);
    setHingeDeg(pivots, 'Pivot_Elevators', -24 * elevatorDeflection);
    setHingeDeg(pivots, 'Pivot_RudderL', -26 * rudderDeflection);
    setHingeDeg(pivots, 'Pivot_RudderR', -26 * rudderDeflection);
    setHingeDeg(pivots, 'Pivot_SlatL', -24 * flapsActual);
    setHingeDeg(pivots, 'Pivot_SlatR', 24 * flapsActual);

    cockpit(input);
    applyF35BGear(root, gearActual);
  };
}
