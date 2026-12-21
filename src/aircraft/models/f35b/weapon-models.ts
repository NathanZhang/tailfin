import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATIONS, type WeaponTelemetry } from '@/simulation/weapon-bay';
import { isMesh } from '../../mesh';
import { AFT, cutBayDoors, FORE, INNER, OUTER, SEAM } from './bay-skin';

const CENTRE = (FORE + AFT) / 2;
const STOW_Y = -0.59;
const STROKE = 0.94;
export const TAIL = 1.83;
export function stationPosition(index: number, extension: number) {
  return new THREE.Vector3(
    STATIONS[index]! * (index < 2 ? 0.828 : 1.215),
    STOW_Y - STROKE * extension,
    CENTRE,
  );
}

// Bake each rigid assembly into one vertex-coloured draw, including the small
// hardware that would otherwise cost more draw calls than the aircraft.
function parts() {
  const pieces: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, tint: number) {
    const color = new THREE.Color(tint);
    const count = g.getAttribute('position').count;
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    g.setAttribute('color', colors);
    pieces.push(g);
  }
  function box(x: number, y: number, z: number, w: number, h: number, l: number, color: number) {
    add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), color);
  }
  function mesh() {
    const geometry = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    return new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.52,
        metalness: 0.28,
      }),
    );
  }
  return { add, box, mesh };
}

// USAF AIM-120 fact sheet, overall envelope 3.66 x 0.178 m, span 0.526 m.
// Local -Z is forward. Both captive stores and detached rounds use this mesh.
export function createMissile() {
  const { add, mesh } = parts();
  const alloy = 0xa6adb2;
  const dark = 0x35393c;
  const body = 0xbac2c9;
  function section(z0: number, z1: number, r0: number, r1: number, color: number) {
    add(
      new THREE.CylinderGeometry(r1, r0, z1 - z0, 24, 1, true)
        .rotateX(Math.PI / 2)
        .translate(0, 0, (z0 + z1) / 2),
      color,
    );
  }
  for (let i = 0; i < 10; i++) {
    const radius = (n: number) => 0.089 * Math.sin((n * Math.PI) / 20);
    section(-TAIL + i * 0.049, -TAIL + (i + 1) * 0.049, radius(i), radius(i + 1), 0xf0ede2);
  }
  section(-1.34, 1.77, 0.089, 0.089, body);
  section(1.77, TAIL, 0.089, 0.073, dark);
  add(new THREE.CircleGeometry(0.073, 24).translate(0, 0, TAIL), 0x121518);
  for (const z of [-1.34, -0.87, -0.56, 0.36, 1.26, 1.71]) section(z, z + 0.016, 0.09, 0.09, dark);
  section(-0.78, -0.717, 0.09, 0.09, 0xf0b51b);
  section(0.43, 0.49, 0.09, 0.09, 0x895032);
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * (0.25 + i / 2);
    for (const rear of [false, true]) {
      const outline = new THREE.Shape();
      outline.moveTo(0.08, 0);
      outline.lineTo(0.263, rear ? 0.11 : 0.255);
      outline.lineTo(0.263, rear ? 0.28 : 0.34);
      outline.lineTo(0.08, rear ? 0.335 : 0.48);
      outline.closePath();
      const fin = new THREE.ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: false });
      // Keep all pieces indexed for the shared geometry.
      fin.setIndex(Array.from({ length: fin.getAttribute('position').count }, (_, j) => j));
      add(
        fin
          .translate(0, 0, -0.006)
          .rotateX(Math.PI / 2)
          .rotateZ(angle)
          .translate(0, 0, rear ? 1.43 : -0.21),
        alloy,
      );
    }
    add(new THREE.BoxGeometry(0.019, 0.031, 0.44).translate(0.088, 0, 1.53).rotateZ(angle), dark);
  }
  const missile = mesh();
  missile.name = 'AIM-120';
  return missile;
}

const white = 0xc1c6c4;
const graphite = 0x343e47;
const steel = 0x78828b;

// Form the liner and raised ribs directly against the curved outer skin.
function lineDoor(skin: THREE.Mesh, x: number) {
  const detail = parts();
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  function plate(z: number, width: number, length: number, height: number, color: number) {
    const g = new THREE.BoxGeometry(width, height, length, 4, 1, Math.ceil(length / 0.22));
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const px = x + pos.getX(i),
        pz = z + pos.getZ(i);
      ray.ray.origin.set(px, -2, pz);
      const y = ray.intersectObject(skin, false)[0]?.point.y ?? -1;
      pos.setXYZ(i, px, y + pos.getY(i) + height / 2 + 0.006, pz);
    }
    g.computeVertexNormals();
    detail.add(g, color);
  }
  plate(CENTRE, 0.442, 4.068, 0.026, white);
  for (let i = 0; i < 9; i++) {
    const z = CENTRE + (i - 4) * 0.445;
    plate(z, 0.36, 0.367, 0.031, steel);
    plate(z + 0.207, 0.42, 0.033, 0.058, white);
  }
  return detail.mesh();
}

function well(side: number, panels: THREE.BufferGeometry[]) {
  const { add, box, mesh } = parts();
  // Extrude the perimeter of the cut all the way to the roof without
  // protruding through the belly where the skin rises fore and aft.
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (const panel of panels) {
    const p = panel.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const j = i % 3 === 2 ? i - 2 : i + 1;
      const x = p.getX(i),
        z = p.getZ(i);
      const longEdge =
        x === p.getX(j) && (Math.abs(x - side * INNER) < 1e-5 || Math.abs(x - side * OUTER) < 1e-5);
      const shortEdge = z === p.getZ(j) && (Math.abs(z - FORE) < 1e-5 || Math.abs(z - AFT) < 1e-5);
      if (!longEdge && !shortEdge) continue;
      const n = vertices.length / 3;
      vertices.push(
        x,
        p.getY(i),
        z,
        p.getX(j),
        p.getY(j),
        p.getZ(j),
        x,
        -0.25,
        z,
        p.getX(j),
        -0.25,
        p.getZ(j),
      );
      triangles.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    }
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  walls.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array((vertices.length / 3) * 2), 2),
  );
  walls.setIndex(triangles);
  walls.computeVertexNormals();
  add(walls, steel);
  const x = side * SEAM;
  box(x, -0.245, CENTRE, OUTER - INNER, 0.05, AFT - FORE, graphite);
  for (const edge of [INNER, OUTER]) {
    const height = edge === INNER ? 0.64 : 0.45;
    for (let i = 0; i < 10; i++)
      box(
        side * edge,
        -0.25 - height / 2,
        FORE + 0.2 + i * 0.41,
        0.042,
        height - 0.05,
        0.048,
        white,
      );
  }
  for (let i = 0; i < 9; i++) box(x, -0.28, CENTRE + (i - 4) * 0.45, 0.85, 0.06, 0.055, white);
  for (const dx of [-0.037, 0.037]) box(x + dx, -0.334, CENTRE, 0.034, 0.035, 3.88, white);
  const shell = mesh();
  shell.material.side = THREE.DoubleSide;
  return shell;
}

function launcher() {
  const { box, mesh } = parts();
  box(0, 0.16, 0, 0.096, 0.086, 1.81, steel);
  box(0, 0.11, 0, 0.075, 0.032, 1.73, graphite);
  for (const z of [-0.73, 0.73]) {
    box(0, 0.158, z, 0.16, 0.11, 0.22, white);
    box(0, 0.216, z, 0.095, 0.016, 0.105, graphite);
  }
  return mesh();
}

export function closePreviewBays(model: THREE.Object3D) {
  model.traverse((node) => {
    if (node.name === 'BayDoor') node.quaternion.identity();
    if (node.name === 'BayInterior') node.visible = false;
  });
}

export function installBays(body: THREE.Object3D) {
  const skin = body.getObjectByName('F35B_Airframe');
  if (!skin || !isMesh(skin)) throw new Error('Missing F-35B belly mesh');
  const doors = cutBayDoors(skin);
  const store = createMissile();
  const rail = launcher();
  const pivots = doors.map((geometry, i) => {
    const side = i < 2 ? -1 : 1;
    const inner = !(i % 2);
    const door = new THREE.Mesh(geometry, skin.material);
    const pivot = new THREE.Group();
    pivot.name = 'BayDoor';
    pivot.position.set(side * (inner ? INNER : OUTER + 0.035), inner ? -0.993 : -0.835, CENTRE);
    const liner = lineDoor(door, side * (SEAM + (inner ? -0.225 : 0.225)));
    door.position.copy(pivot.position).negate();
    liner.position.copy(door.position);
    pivot.add(door, liner);
    body.add(pivot);
    // The inner hinge climbs aft along the rising skin. A horizontal
    // axis here would sweep the liner into the rear fins at full travel.
    const axis = new THREE.Vector3(0, inner ? 0.035 : 0, 1).normalize();
    return { pivot, liner, side, axis, angle: side * (inner ? -1.65 : 1.85) };
  });

  const bays = [-1, 1].map((side) => {
    const interior = new THREE.Group();
    interior.name = 'BayInterior';
    interior.add(well(side, side < 0 ? doors.slice(0, 2) : doors.slice(2)));
    body.add(interior);
    const racks = STATIONS.flatMap((s, index) => {
      if (s !== side) return [];
      const mount = new THREE.Group();
      const missile = store.clone();
      mount.position.copy(stationPosition(index, 0));
      mount.add(missile, rail.clone());
      const rods = parts();
      for (const z of [-0.73, 0.73])
        rods.box(mount.position.x, -0.5, CENTRE + z, 0.056, 1, 0.064, white);
      const pistons = rods.mesh();
      pistons.position.y = -0.27;
      interior.add(mount, pistons);
      return [{ index, mount, missile, pistons }];
    });
    return { side, interior, racks };
  });

  function update(state?: WeaponTelemetry) {
    const active = state ? STATIONS[state.station] : 0;
    for (const { pivot, side, angle, axis, liner } of pivots) {
      const open = active === side && state ? state.door : 0;
      pivot.quaternion.setFromAxisAngle(axis, angle * open);
      liner.visible = open > 0;
    }
    for (const { side, interior, racks } of bays) {
      interior.visible = side === active && !!state?.door;
      for (const { index, mount, missile, pistons } of racks) {
        const extension = index === state?.station ? state.rack : 0;
        mount.position.y = STOW_Y - STROKE * extension;
        pistons.scale.y = -mount.position.y - 0.47;
        missile.visible = !state || index >= STATIONS.length - state.remaining;
      }
    }
  }
  update();
  return { store, update };
}
