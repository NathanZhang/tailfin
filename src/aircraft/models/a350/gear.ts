import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DisposableBag } from '@engine/core/disposable';

export const LANDING_GEAR_NAMES = {
  nose: 'LandingGear_Nose',
  left: 'LandingGear_Main_L',
  right: 'LandingGear_Main_R',
} as const;

export const LANDING_GEAR_RETRACT_RAD = THREE.MathUtils.degToRad(95);

const NOSE_Z = 5.43 - 36.895;
const WHEELBASE = 32.48;
const TRACK = 10.73;
const MAIN_RAKE = 0.66;
const NOSE_HINGE_Y = -1.55;
const MAIN_HINGE_Y = -2.05;
const NOSE_STROKE = 0.76;
const CONTACT_Y = -6.22;
const NOSE_RADIUS = 0.53;
const NOSE_AXLE_Y = CONTACT_Y + NOSE_RADIUS - NOSE_HINGE_Y;
const TORQUE_TOP_Y = NOSE_AXLE_Y * 0.63;
const TORQUE_BOTTOM_Y = 0.13;
const TORQUE_ARM = Math.hypot((TORQUE_TOP_Y - NOSE_AXLE_Y - TORQUE_BOTTOM_Y) / 2, 0.21);

type Point = [number, number, number];

function link(from: Point, to: Point, radius: number, tipRadius = radius) {
  const start = new THREE.Vector3(...from);
  const delta = new THREE.Vector3(...to).sub(start);
  const tube = new THREE.CylinderGeometry(tipRadius, radius, delta.length(), 12);
  const middle = start.addScaledVector(delta, 0.5);
  return tube
    .applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()),
    )
    .translate(middle.x, middle.y, middle.z);
}

function revolved(profile: [number, number][], radius: number, width: number) {
  const points = profile.map(([r, x]) => new THREE.Vector2(r * radius, x * width));
  return new THREE.LatheGeometry(points, 24).rotateZ(-Math.PI / 2);
}

function occlude(geometry: THREE.BufferGeometry, levels: number[]) {
  const count = geometry.getAttribute('position').count;
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  for (let i = 0; i < count; i++) {
    const value = levels[i % levels.length]!;
    color.setXYZ(i, value, value, value);
  }
  return geometry.setAttribute('color', color);
}

function wheel(radius: number, width: number, main: boolean) {
  const shoulder: [number, number, number?][] = [
    [0.43, -0.41, 0.52],
    [0.54, -0.47],
    [0.68, -0.5],
    [0.8, -0.485],
    [0.9, -0.428],
    [0.96, -0.353],
    [0.99, -0.267],
    [0.994, -0.223],
    [0.973, -0.21, 0.18],
    [0.996, -0.197],
    [1, -0.101],
    [0.979, -0.088, 0.18],
    [1, -0.075],
  ];
  const profile = [
    ...shoulder,
    ...shoulder.toReversed().map(([r, x, light]) => [r, -x, light] as const),
  ];
  const tire = revolved(
    profile.map(([r, x]) => [r, x]),
    radius,
    width,
  );
  const rim = revolved(
    [
      [0, -0.42],
      [0.33, -0.42],
      [0.4, -0.46],
      [0.458, -0.464],
      [0.458, 0.464],
      [0.421, 0.476],
      [0.398, 0.443],
      [0.378, 0.441],
      [0.353, 0.323],
      [0.324, 0.251],
      [0.187, 0.251],
      [0.174, 0.36],
      [0.161, 0.373],
      [0.15, 0.454],
      [0.116, 0.489],
      [0, 0.489],
    ],
    radius,
    width,
  );
  const vents = revolved(
    [
      [0.339, 0.285],
      [0.179, 0.285],
    ],
    radius,
    width,
  );
  const rubber = [
    occlude(
      tire,
      profile.map(([, , light]) => light ?? 1),
    ),
    occlude(vents, [0.29]),
  ];
  if (main) {
    rubber.push(
      occlude(
        revolved(
          [
            [0.165, -0.41],
            [0.185, -0.62],
            [0.29, -0.62],
            [0.326, -0.56],
            [0.326, -0.39],
          ],
          radius,
          width,
        ),
        [0.7, 1.3, 1.75, 1.18, 0.75],
      ),
    );
  }
  const ribs: THREE.BufferGeometry[] = [rim];
  const hardware: THREE.BufferGeometry[] = [
    revolved(
      [
        [0.168, 0.381],
        [0.157, 0.436],
      ],
      radius,
      width,
    ),
  ];
  const rib = new THREE.BoxGeometry(width * 0.093, radius * 0.187, radius * 0.035).translate(
    width * 0.29,
    radius * 0.262,
    0,
  );
  const nut = new THREE.CylinderGeometry(radius * 0.022, radius * 0.022, width * 0.048, 6)
    .rotateZ(Math.PI / 2)
    .translate(width * 0.35, radius * 0.315, 0);
  const count = main ? 18 : 12;
  for (let i = 0; i < count; i++) {
    const angle = (i * Math.PI * 2) / count;
    ribs.push(rib.clone().rotateX(angle));
    hardware.push(nut.clone().rotateX(angle));
  }
  return {
    alloy: mergeGeometries(ribs),
    chrome: mergeGeometries(hardware),
    rubber: mergeGeometries(rubber),
  };
}

const MAIN_PINS = {
  jack: [0.67, 0.18, 0.69],
  jackLug: [0, -1.95, 0.69],
  stay: [1.24, 0.2, -0.68],
  stayLug: [0, -1.8, 0],
  roof: -1.56 - MAIN_HINGE_Y,
} satisfies PinLayout;
const NOSE_PINS = {
  jack: [0.31, 0.34, -0.48],
  jackLug: [0.31, -2.2, 0],
  stay: [-0.31, 0.46, -0.76],
  stayLug: [-0.31, -2.35, 0],
  roof: -0.49 - NOSE_HINGE_Y,
} satisfies PinLayout;

interface PinLayout {
  jack: Point;
  jackLug: Point;
  stay: Point;
  stayLug: Point;
  roof: number;
}

function buildLeg(
  bag: DisposableBag,
  materials: { alloy: THREE.Material; chrome: THREE.Material; rubber: THREE.Material },
  main: boolean,
) {
  const leg = new THREE.Group();
  const radius = main ? 0.7 : NOSE_RADIUS;
  const width = main ? 0.53 : 0.39;
  const y = CONTACT_Y + radius - (main ? MAIN_HINGE_Y : NOSE_HINGE_Y);
  const rake = main ? MAIN_RAKE : 0;
  const strut = main ? 0.195 : 0.15;
  const along = (t: number): Point => [0, t * y, rake * t];
  const pins = main ? MAIN_PINS : NOSE_PINS;

  function batch(
    parent: THREE.Object3D,
    material: THREE.Material,
    parts: THREE.BufferGeometry[],
    name = '',
  ) {
    const mesh = new THREE.Mesh(bag.track(mergeGeometries(parts)), material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const upper = [
    link(along(0), along(0.65), strut * 1.18, strut),
    link(along(0.27), along(0.31), strut * 1.32),
    link(along(0.56), along(0.59), strut * 1.14),
    link(along(0.62), along(0.65), strut * 1.14),
    ...[pins.jackLug, pins.stayLug].map((pin) => link(along(pin[1] / y), pin, strut * 0.53)),
  ];
  const pipes = [-1, 1].map((side) => {
    const x = side * strut;
    return link([x, y * 0.21, rake * 0.21], [x, y * 0.64, rake * 0.64], 0.024);
  });
  const chrome: THREE.BufferGeometry[] = [];
  if (main) {
    pipes.push(link(along(0.63), along(0.97), strut * 0.68));
    for (const sign of [-1, 1]) {
      const knee: Point = [0.06 * sign, y * 0.8, rake * 0.8 + 0.45];
      upper.push(
        link([0.12 * sign, y * 0.63, rake * 0.63 + 0.12], knee, 0.047),
        link(knee, [0.12 * sign, y + 0.13, rake + 0.09], 0.042),
      );
    }
    upper.push(
      link([-0.11, y * 0.8, rake * 0.8 + 0.45], [0.11, y * 0.8, rake * 0.8 + 0.45], 0.063),
    );
  } else {
    chrome.push(link(along(-0.37), along(-0.03), strut * 0.68));
    const arm = batch(
      leg,
      materials.alloy,
      [
        link([-0.085, 0, 0], [-0.045, TORQUE_ARM, 0], 0.039),
        link([0.085, 0, 0], [0.045, TORQUE_ARM, 0], 0.039),
        link([-0.12, 0, 0], [0.12, 0, 0], 0.059),
      ],
      'TorqueTop',
    );
    arm.position.set(0, TORQUE_TOP_Y, 0.115);
    batch(
      leg,
      materials.alloy,
      [
        link([-0.08, 0, 0], [-0.06, TORQUE_ARM, 0], 0.035),
        link([0.08, 0, 0], [0.06, TORQUE_ARM, 0], 0.035),
        link([-0.12, TORQUE_ARM, 0], [0.12, TORQUE_ARM, 0], 0.056),
        link([-0.12, 0, 0], [0.12, 0, 0], 0.059),
      ],
      'TorqueBottom',
    );
  }
  batch(leg, materials.alloy, upper);
  batch(leg, materials.chrome, pipes);

  const fixed = new THREE.Group();
  fixed.name = 'Trunnion';
  leg.add(fixed);
  const bearing: Point = main ? [0, 0, 0.44] : [0.39, 0, 0];
  const other: Point = [-bearing[0], 0, -bearing[2]];
  batch(fixed, materials.alloy, [
    link(bearing, other, strut * 0.75),
    ...[bearing, other, pins.stay, pins.jack].flatMap(([x, h, z]) => [
      link([x, h, z], [x, pins.roof, z], 0.09, 0.13),
      link([x, pins.roof - 0.045, z], [x, pins.roof, z], 0.17),
    ]),
  ]);
  const eye = (height: number) => new THREE.SphereGeometry(0.092, 10, 8).translate(0, height, 0);
  const barrel =
    new THREE.Vector3(...pins.jack).distanceTo(new THREE.Vector3(...pins.jackLug)) * 0.54;
  const jack = batch(
    fixed,
    materials.alloy,
    [
      link([0, 0, 0], [0, barrel, 0], 0.083),
      link([0, barrel - 0.08, 0], [0, barrel, 0], 0.102),
      eye(0),
    ],
    'Jack',
  );
  jack.position.set(...pins.jack);
  batch(jack, materials.chrome, [link([0, -barrel, 0], [0, 0, 0], 0.048), eye(0)], 'Ram');

  const span = new THREE.Vector3(...pins.stay).distanceTo(new THREE.Vector3(...pins.stayLug));
  const arm = Math.hypot(span / 2, 0.09);
  const upperArm = batch(
    fixed,
    materials.alloy,
    [link([0, 0, 0], [0, arm, 0], 0.073, 0.053), eye(0), eye(arm)],
    'UpperStay',
  );
  upperArm.position.set(...pins.stay);
  batch(fixed, materials.alloy, [link([0, 0, 0], [0, arm, 0], 0.062), eye(arm)], 'LowerStay');

  const bogie = new THREE.Group();
  bogie.name = 'Truck';
  bogie.position.set(...along(1));
  leg.add(bogie);
  const alloy: THREE.BufferGeometry[] = [link([0, -0.07, 0], [0, 0.19, 0], strut)];
  const rubber: THREE.BufferGeometry[] = [];
  const axlePitch = 1.55;
  if (main) {
    alloy.push(link([0, 0, -axlePitch], [0, 0, axlePitch], 0.185));
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const hose = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.14, 0.09, 0),
          new THREE.Vector3(side * 0.23, 0.39, end * 0.32),
          new THREE.Vector3(side * 0.29, 0.27, end * 1.22),
          new THREE.Vector3(side * 0.4, 0.16, end * axlePitch),
        ]);
        rubber.push(occlude(new THREE.TubeGeometry(hose, 8, 0.022, 6), [0.66]));
      }
    }
  }
  const parts = wheel(radius, width, main);
  for (const z of main ? [-axlePitch, 0, axlePitch] : [0]) {
    const spacing = main ? (z === 0 ? 1.47 : 1.4) : 0.75;
    const half = spacing / 2;
    alloy.push(link([-half, 0, z], [half, 0, z], strut * 0.65));
    for (const x of [-half, half]) {
      const mount = (part: THREE.BufferGeometry) =>
        part
          .clone()
          .rotateY(x < 0 ? Math.PI : 0)
          .translate(x, 0, z);
      rubber.push(mount(parts.rubber));
      alloy.push(mount(parts.alloy));
      chrome.push(mount(parts.chrome));
    }
  }

  batch(bogie, materials.alloy, alloy);
  batch(bogie, materials.chrome, chrome);
  batch(bogie, materials.rubber, rubber);
  return leg;
}

const axisY = new THREE.Vector3(0, 1, 0);

export function bindGearLeg(leg: THREE.Object3D): (retracted: number) => void {
  const main = leg.name !== LANDING_GEAR_NAMES.nose;
  const side = leg.name === LANDING_GEAR_NAMES.right ? -1 : 1;
  const pins = main ? MAIN_PINS : NOSE_PINS;
  const fixed = leg.getObjectByName('Trunnion')!;
  fixed.scale.x = side;
  const bogie = leg.getObjectByName('Truck')!;
  const torqueTop = leg.getObjectByName('TorqueTop');
  const torqueBottom = leg.getObjectByName('TorqueBottom');
  const jack = fixed.getObjectByName('Jack')!;
  const ram = jack.getObjectByName('Ram')!;
  const upper = fixed.getObjectByName('UpperStay')!;
  const lower = fixed.getObjectByName('LowerStay')!;
  const armSq =
    upper.position.distanceToSquared(new THREE.Vector3(...pins.stayLug)) / 4 + 0.09 ** 2;
  const delta = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const movingPin = (p: Point) => {
    delta.set(...p).applyQuaternion(leg.quaternion);
    delta.x *= side;
    return delta;
  };
  const aim = (obj: THREE.Object3D) => obj.quaternion.setFromUnitVectors(axisY, delta.normalize());

  let last: number | undefined;
  return (retracted) => {
    if (last === retracted) return;
    last = retracted;
    const angle = retracted * LANDING_GEAR_RETRACT_RAD;
    if (main) {
      leg.rotation.z = side * angle;
      bogie.rotation.x = Math.sin(Math.PI * retracted) * THREE.MathUtils.degToRad(5);
    } else {
      leg.rotation.x = angle;
      bogie.position.y = NOSE_AXLE_Y + NOSE_STROKE * retracted;
      if (torqueTop && torqueBottom) {
        torqueBottom.position.set(0, bogie.position.y + TORQUE_BOTTOM_Y, torqueTop.position.z);
        const gap = torqueTop.position.y - torqueBottom.position.y;
        const fold = Math.acos(gap / (2 * TORQUE_ARM));
        torqueTop.rotation.x = Math.PI - fold;
        torqueBottom.rotation.x = fold;
      }
    }
    fixed.quaternion.copy(leg.quaternion).invert();

    movingPin(pins.jackLug).sub(jack.position);
    ram.position.y = delta.length();
    aim(jack);

    movingPin(pins.stayLug).sub(upper.position);
    const { x, y, z } = delta;
    if (main) bend.set(x * z, y * z, -(x * x + y * y));
    else bend.set(0, z, -y);
    bend.setLength(Math.sqrt(Math.max(0, armSq - delta.lengthSq() / 4)));
    lower.position.copy(upper.position).addScaledVector(delta, 0.5).add(bend);
    delta.copy(lower.position).sub(upper.position);
    aim(upper);
    movingPin(pins.stayLug).sub(lower.position);
    aim(lower);
  };
}

export function createAirbusLandingGear(bag: DisposableBag): THREE.Group {
  const finish = (name: string, color: number, metalness: number, roughness: number) =>
    bag.track(new THREE.MeshStandardMaterial({ name, color, metalness, roughness }));
  const materials = {
    alloy: finish('GearAlloy', 0x969fa6, 0.49, 0.41),
    chrome: finish('GearPiston', 0xe4e9ee, 0.88, 0.17),
    rubber: finish('GearRubber', 0x27292d, 0.01, 0.71),
  };
  materials.rubber.vertexColors = true;
  const root = new THREE.Group();
  root.name = 'LandingGear';
  const nose = buildLeg(bag, materials, false);
  const left = buildLeg(bag, materials, true);
  const right = left.clone();
  nose.name = LANDING_GEAR_NAMES.nose;
  left.name = LANDING_GEAR_NAMES.left;
  right.name = LANDING_GEAR_NAMES.right;
  nose.position.set(0, NOSE_HINGE_Y, NOSE_Z);
  left.position.set(-TRACK / 2, MAIN_HINGE_Y, NOSE_Z + WHEELBASE - MAIN_RAKE);
  right.position.set(TRACK / 2, MAIN_HINGE_Y, left.position.z);
  for (const leg of [nose, left, right]) {
    bindGearLeg(leg)(1);
    leg.visible = false;
  }
  root.add(nose, left, right);
  bag.add(() => root.removeFromParent());
  return root;
}
