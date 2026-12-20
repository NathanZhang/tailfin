import * as THREE from 'three/webgpu';
import type { AircraftRigUpdateInput } from '../../runtime';

const DEG = Math.PI / 180;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const REST_QUAT_KEY = 'f35cRestQuat';
const REST_POS_KEY = 'f35cRestPos';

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
    if (
      node.name.startsWith('Pivot_Door') ||
      node.name.startsWith('Pivot_Gear') ||
      node.name === 'Pivot_NoseBrace'
    ) {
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

function setMainGearStow(
  pivots: Map<string, PivotBinding>,
  name: string,
  side: -1 | 1,
  retracted: number,
) {
  const binding = pivots.get(name);
  if (!binding) return;
  // Swing forward and inboard into the deeper fuselage wheel well so tire and drag brace stay clear of the thin wing root.
  tempQuat.setFromAxisAngle(AXIS_Y, -side * 22 * retracted * DEG);
  tempQuat2.setFromAxisAngle(AXIS_Z, -side * 24 * retracted * DEG);
  tempQuat3.setFromAxisAngle(AXIS_X, 84 * retracted * DEG);
  binding.node.quaternion
    .copy(binding.rest)
    .multiply(tempQuat)
    .multiply(tempQuat2)
    .multiply(tempQuat3);
  binding.node.position.set(
    binding.restPos.x - side * 0.62 * retracted,
    binding.restPos.y - 0.45 * retracted,
    binding.restPos.z,
  );
}

const DOOR_PIVOTS = [
  'Pivot_DoorNoseL',
  'Pivot_DoorNoseR',
  'Pivot_DoorNoseAft',
  'Pivot_DoorMain1L',
  'Pivot_DoorMain1R',
  'Pivot_DoorMain2L',
  'Pivot_DoorMain2R',
] as const;

const GEAR_PIVOTS = [
  'Pivot_GearNose',
  'Pivot_NoseBrace',
  'Pivot_GearMainL',
  'Pivot_GearMainR',
] as const;

// Nose strut trunnion & aft drag brace kinematics (in forward/up plane, metres):
// Trunnion at (fwd=3.74, up=-0.58), strut lug at (fwd=3.55, up=-1.38),
// aft bay hinge at (fwd=2.38, up=-0.72).
const NOSE_PIV_FWD = 3.74;
const NOSE_PIV_UP = -0.58;
const NOSE_LUG_DFWD = -0.19;
const NOSE_LUG_DUP = -0.8;
const BRACE_AFT_FWD = 2.38;
const BRACE_AFT_UP = -0.72;
const REST_BRACE_DFWD = NOSE_PIV_FWD + NOSE_LUG_DFWD - BRACE_AFT_FWD;
const REST_BRACE_DUP = NOSE_PIV_UP + NOSE_LUG_DUP - BRACE_AFT_UP;
const REST_BRACE_LEN = Math.hypot(REST_BRACE_DFWD, REST_BRACE_DUP);
const REST_BRACE_ANG = Math.atan2(REST_BRACE_DUP, REST_BRACE_DFWD);

/**
 * Applies the F-35C landing gear retraction/extension sequence:
 * - Stage 1 (0.00 -> 0.26): forward nose bay doors and both main bay doors swing open.
 * - Stage 2 (0.22 -> 0.86): nose gear swings down/aft while the aft drag brace tracks the strut lug
 *   and opens the linked aft nose door; main gears swing down/outboard from the bays.
 * - Stage 3 (0.86 -> 1.00): forward main bay doors close flush behind the extended main struts.
 */
export function applyF35CGear(root: THREE.Object3D, gearActual: number) {
  const pivots = getPivots(root);
  const g = Math.max(0, Math.min(1, gearActual));
  const stowed = g <= 0.005;

  const up = root.getObjectByName('GearUp');
  if (up) up.visible = stowed;

  const noseDoor = smoothstep(0.0, 0.26, g);
  const mainDoor1 = g < 0.5 ? smoothstep(0.0, 0.24, g) : 1 - smoothstep(0.86, 1.0, g);
  const mainDoor2 = smoothstep(0.0, 0.26, g);
  const legExtend = smoothstep(0.22, 0.86, g);
  const retracted = 1 - legExtend;

  // Nose doors and aft main doors are modeled open at rest; forward main doors are closed at rest.
  // The aft nose door is mechanically linked to the aft drag brace, so it opens/closes in sync with the nose leg.
  setHingeDeg(pivots, 'Pivot_DoorNoseL', -95 * (1 - noseDoor));
  setHingeDeg(pivots, 'Pivot_DoorNoseR', 95 * (1 - noseDoor));
  setHingeDeg(pivots, 'Pivot_DoorNoseAft', 36 * retracted);
  setHingeDeg(pivots, 'Pivot_DoorMain1L', 85 * mainDoor1);
  setHingeDeg(pivots, 'Pivot_DoorMain1R', -85 * mainDoor1);
  setHingeDeg(pivots, 'Pivot_DoorMain2L', -92 * (1 - mainDoor2));
  setHingeDeg(pivots, 'Pivot_DoorMain2R', 92 * (1 - mainDoor2));

  const noseTheta = 86 * retracted * DEG;
  const noseGear = pivots.get('Pivot_GearNose');
  if (noseGear) {
    tempQuat.setFromAxisAngle(AXIS_X, noseTheta);
    noseGear.node.quaternion.copy(noseGear.rest).multiply(tempQuat);
    noseGear.node.position.copy(noseGear.restPos);
  }

  const noseBrace = pivots.get('Pivot_NoseBrace');
  if (noseBrace) {
    const cos = Math.cos(noseTheta);
    const sin = Math.sin(noseTheta);
    const lugFwd = NOSE_PIV_FWD + NOSE_LUG_DFWD * cos - NOSE_LUG_DUP * sin;
    const lugUp = NOSE_PIV_UP + NOSE_LUG_DFWD * sin + NOSE_LUG_DUP * cos;
    const dFwd = lugFwd - BRACE_AFT_FWD;
    const dUp = lugUp - BRACE_AFT_UP;
    const deltaAng = Math.atan2(dUp, dFwd) - REST_BRACE_ANG;
    const braceScale = Math.hypot(dFwd, dUp) / REST_BRACE_LEN;
    tempQuat.setFromAxisAngle(AXIS_X, deltaAng);
    noseBrace.node.quaternion.copy(noseBrace.rest).multiply(tempQuat);
    noseBrace.node.scale.set(1, 1, braceScale);
  }

  setMainGearStow(pivots, 'Pivot_GearMainL', -1, retracted);
  setMainGearStow(pivots, 'Pivot_GearMainR', 1, retracted);

  for (const name of DOOR_PIVOTS) {
    const binding = pivots.get(name);
    if (binding) binding.node.visible = !stowed;
  }

  const showLegs = g > 0.22;
  for (const name of GEAR_PIVOTS) {
    const binding = pivots.get(name);
    if (binding) binding.node.visible = showLegs;
  }

  const light = root.getObjectByName('LandingLight');
  if (light) light.visible = g > 0.5;
}

export function bindFighterControls(root: THREE.Object3D) {
  const cockpit = bindCockpitControls(root);
  return (input: AircraftRigUpdateInput) => {
    applyF35CGear(root, input.gearActual);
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
