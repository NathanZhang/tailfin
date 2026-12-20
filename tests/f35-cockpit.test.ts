import { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMesh } from '@/aircraft/mesh';
import { installFighterCockpit, prepareFighterPreview } from '@/aircraft/models/f35/cockpit';
import { DEFAULT_FLIGHT_SETTINGS, HUD_LAYER } from '@/config/constants';
import { AIRCRAFT_MODULES } from '@/aircraft/registry';
import * as symbols from '@/avionics/fighter-symbols';
import { createFighterDisplays } from '@/avionics/fighter-displays';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import { loadTestModel } from './glb';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(['f-35b', 'f-35c'] as const)('%s cockpit', (id) => {
  it('keeps both faces upright, at scale and clear of the coaming through head movement', async () => {
    const root = await loadTestModel(id);
    root.updateMatrixWorld();
    const eye = root.getObjectByName('Pilot_Eye_Anchor')!.getWorldPosition(new THREE.Vector3());
    const cast = new THREE.Raycaster();
    for (const [name, width, height] of [
      ['PCD', 0.508, 0.2032],
      ['SFD', 0.074, 0.074],
    ] as const) {
      const mesh = root.getObjectByName(name);
      if (!mesh || !isMesh(mesh)) throw Error('Missing screen ' + name);
      const { position, uv } = mesh.geometry.attributes;
      if (!position || !uv) throw Error('Missing face attributes');
      const corner = (u: number, v: number) => {
        for (let i = 0; i < uv.count; i++) {
          if (Math.abs(uv.getX(i) - u) < 0.001 && Math.abs(uv.getY(i) - v) < 0.001)
            return new THREE.Vector3()
              .fromBufferAttribute(position, i)
              .applyMatrix4(mesh.matrixWorld);
        }
        throw Error('Missing UV corner');
      };
      const top = corner(0, 0);
      const right = corner(1, 0).sub(top);
      const down = corner(0, 1).sub(top);
      expect(right.x).toBeCloseTo(width, 4);
      expect(down.y).toBeLessThan(0);
      expect(down.length()).toBeCloseTo(height, 4);
      expect(right.dot(down)).toBeCloseTo(0, 5);
      for (const offset of [-0.03, 0, 0.02]) {
        const origin = eye.clone();
        origin.y += offset;
        for (const u of [0.01, 0.5, 0.99])
          for (const v of [0.01, 0.5, 0.99]) {
            const point = top.clone().addScaledVector(right, u).addScaledVector(down, v);
            cast.set(origin, point.sub(origin).normalize());
            const hit = cast.intersectObject(root)[0];
            expect(hit?.object.name, name + ' at ' + u + ', ' + v).toBe(name);
          }
      }
    }
  });

  it('registers the forward visor with the pilot view and keeps it out of the hangar and chase views', async () => {
    const root = await loadTestModel(id);
    const nodes = new Map<string, THREE.Object3D>();
    root.traverse((node) => {
      if (node.name) nodes.set(node.name, node);
    });
    const bag = new DisposableBag();
    const screens = traceScreens();
    const params = { ...DEFAULT_FLIGHT_SETTINGS };
    try {
      const update = installFighterCockpit(
        { params, bag },
        nodes,
        id === 'f-35b' ? () => 0 : undefined,
      );
      const f = createInitialTelemetry('open-ocean', 0.7);
      f.rollDeg = -24;
      f.pitchDeg = 7;
      f.altFt = 12500;
      f.tasKt = 917.7;
      f.iasKt = 533.9;
      f.oatC = -56.5;
      params.cameraMode = 'cockpit';
      update(f, 0, 0, 0, 0);
      const visor = root.getObjectByName('F35_Visor');
      expect(visor?.visible).toBe(true);
      expect(visor?.frustumCulled).toBe(false);
      expect(visor?.layers.isEnabled(HUD_LAYER)).toBe(true);
      expect(visor?.layers.isEnabled(0)).toBe(false);
      expect((visor as THREE.Mesh).material).toMatchObject({ depthTest: false, depthWrite: false });
      expect(nodes.get('Canopy')?.visible).toBe(false);
      expect(screens[2]?.angles[0]).toBeCloseTo((24 * Math.PI) / 180);
      for (const screen of screens) {
        expect(screen.labels).toContain('12500');
        expect(screen.labels).toContain('534');
      }
      expect(screens[2]?.labels).toEqual(expect.arrayContaining(['KIAS', 'M 1.60']));
      const preview = root.clone();
      prepareFighterPreview(preview);
      expect(preview.getObjectByName('F35_Visor')).toBeUndefined();
      expect(preview.getObjectByName('Canopy')?.visible).toBe(true);
      expect(visor?.visible).toBe(true);
      params.cameraMode = 'chase';
      update(f, 0, 0, 0, 0);
      expect(visor?.visible).toBe(false);
      expect(nodes.get('Canopy')?.visible).toBe(true);
    } finally {
      bag.dispose();
    }
  });

  it('moves the right grip aft and right, slides the left throttle, and lowers the gear lever', async () => {
    const root = await loadTestModel(id);
    const stick = root.getObjectByName('Pivot_Stick')!;
    const lever = root.getObjectByName('Pivot_GearHandle')!;
    const slider = root.getObjectByName('Pivot_Throttle')!;
    const idle = slider.position.clone();
    const update = AIRCRAFT_MODULES[id].bindControls(root);
    const input = {
      dt: 0.01,
      elapsed: 0,
      weather: 'sky-clear',
      cameraMode: 'cockpit',
      rpm: 0,
      flapsActual: 0,
      rudderDeflection: 0,
      gearActual: 1,
      throttle: 1,
      aileronDeflection: 1,
      elevatorDeflection: 1,
    } as const;
    update(input);
    expect(slider.position.x).toBeLessThan(0);
    expect(slider.position.z).toBeCloseTo(idle.z - 0.15);
    expect(slider.quaternion.w).toBeCloseTo(1);
    expect(stick.position.x).toBeGreaterThan(0);
    const grip = new THREE.Vector3(0, 1, 0).applyQuaternion(stick.quaternion);
    expect(grip.x).toBeGreaterThan(0);
    expect(grip.z).toBeGreaterThan(0);
    expect(lever.rotation.x).toBeGreaterThan(0);
    update({ ...input, gearActual: 0, throttle: 0 });
    expect(lever.rotation.x).toBeLessThan(0);
    expect(slider.position.distanceTo(idle)).toBeCloseTo(0);
  });
});

it('keeps the F-35B bow against the glass and the exterior skin behind both side liners', async () => {
  const root = await loadTestModel('f-35b');
  root.updateMatrixWorld();
  const eye = root.getObjectByName('Pilot_Eye_Anchor')!.getWorldPosition(new THREE.Vector3());
  const cast = new THREE.Raycaster();
  const inside = root.getObjectByName('Cockpit')!.getObjectsByProperty('isMesh', true);
  const view = (x: number, y: number, z: number) => {
    cast.set(eye, new THREE.Vector3(x, y, z).normalize());
    return cast.intersectObject(root);
  };
  for (const side of [-1, 1]) {
    for (const [x, y, z] of [
      [0, 0.27, -0.267],
      [0.43, 0.077, -0.249],
      [0.603, -0.223, -0.221],
    ] as const) {
      const hits = view(side * x, y, z);
      const glass = hits.find((hit) => hit.object.name === 'Canopy')!;
      expect(inside).toContain(hits[0]?.object);
      expect(glass.distance - hits[0]!.distance).toBeLessThan(0.035);
      expect(hits.some((hit) => hit.object.name === 'F35B_Airframe')).toBe(false);
    }
    // Sightlines either side of the bow must stay clear when looking out.
    for (const z of [-0.42, -0.1]) expect(view(side * 0.55, 0, z)[0]?.object.name).toBe('Canopy');
    for (const z of [-0.31, -0.12, 0.04, 0.18, 0.28]) {
      for (const y of [-0.32, -0.4, -0.49])
        expect(inside).toContain(view(side * 0.59, y, z)[0]?.object);
    }
  }
});

function traceScreens() {
  const screens: { angles: number[]; offsets: number[]; labels: string[] }[] = [];
  const noop = () => {};
  const log = new Map<CanvasRenderingContext2D, string[]>();
  const draw = symbols.text;
  vi.spyOn(symbols, 'text').mockImplementation((ctx, s, ...args) => {
    log.get(ctx)?.push(s);
    draw(ctx, s, ...args);
  });
  vi.stubGlobal('document', {
    createElement() {
      const angles: number[] = [],
        offsets: number[] = [],
        labels: string[] = [];
      screens.push({ angles, offsets, labels });
      const ctx = new Proxy(
        {
          rotate(angle: number) {
            angles.push(angle);
          },
          translate(x: number, y: number) {
            if (x === 0) offsets.push(y);
          },
          createLinearGradient: () => ({ addColorStop: noop }),
        },
        { get: (o, k): unknown => Reflect.get(o, k) ?? noop },
      );
      log.set(ctx as unknown as CanvasRenderingContext2D, labels);
      return { getContext: () => ctx };
    },
  });
  return screens;
}

describe('F-35 panoramic and standby displays', () => {
  it('reports delivered axial thrust and reheat independently of the lever position', () => {
    const screens = traceScreens();
    const bag = new DisposableBag();
    const displays = createFighterDisplays(bag);
    const labels = screens[0]!.labels;
    const f = createInitialTelemetry('open-ocean', 1);
    try {
      f.jet = { spool: 1, afterburner: 1, conversion: 0, axialThrustN: 124000 };
      displays.update(f, 1, false, 0);
      expect(labels).toContain('A/B');
      expect(labels).toContain('124kN');
      labels.length = 0;
      f.throttle = 0.81;
      f.jet = { spool: 1, afterburner: 0, conversion: 1, axialThrustN: 0, liftCommand: 'INC' };
      displays.update(f, 2, false, 1);
      expect(labels).not.toContain('A/B');
      expect(labels).toContain('0kN');
      expect(labels).toContain('THR INC');
      expect(labels).toContain('81%');
      labels.length = 0;
      f.throttle = 0.51;
      f.jet = { ...f.jet, liftCommand: 'DEC' };
      displays.update(f, 3, false, 1);
      expect(labels).toContain('THR DEC');
      expect(labels).toContain('51%');
    } finally {
      bag.dispose();
    }
  });

  it('uses current pitch and bank on both displays between system updates and flags lost attitude', () => {
    const screens = traceScreens();
    const bag = new DisposableBag();
    const displays = createFighterDisplays(bag);
    const f = createInitialTelemetry('swiss-alps', 0.6);
    try {
      displays.update(f, 1, false, null);
      const version = displays.primary.version;
      displays.update(f, 1, false, null);
      expect(displays.primary.version).toBe(version);
      for (const roll of [-37, 0, 52]) {
        for (const screen of screens) screen.angles.length = 0;
        f.rollDeg = roll;
        f.pitchDeg = roll / 2;
        displays.update(f, 1.01, false, null);
        for (const screen of screens) {
          expect(screen.angles[0]).toBeCloseTo((-roll * Math.PI) / 180);
          expect(screen.offsets.at(-1)).toBeCloseTo(f.pitchDeg * 6);
        }
      }
      expect(displays.standby.version).toBe(version + 3);
      f.pitchDeg = NaN;
      displays.update(f, 1.02, false, null);
      for (const screen of screens) expect(screen.labels).toContain('ATT');
      f.pitchDeg = -6;
      displays.update(f, 1.03, false, null);
      for (const screen of screens) expect(screen.offsets.at(-1)).toBe(-36);
    } finally {
      bag.dispose();
    }
  });
  it('updates the B conversion and gear status when paused and refreshes after changing view', () => {
    const screens = traceScreens();
    const bag = new DisposableBag();
    const displays = createFighterDisplays(bag);
    const labels = screens[0]!.labels;
    const f = createInitialTelemetry('open-ocean', 0.65);
    try {
      displays.update(f, 1, true, 0);
      expect(labels).toContain('STOVL');
      const standby = displays.standby.version;
      labels.length = 0;
      f.gearActual = 0.4;
      displays.update(f, 1, true, 0.45);
      expect(labels).toContain('TRANS');
      expect(labels).toContain('45%');
      expect(displays.standby.version).toBe(standby);
      labels.length = 0;
      f.headingDeg = 359.8;
      displays.update(f, 1, true, 0.45, true);
      expect(labels).toContain('000°');
      expect(displays.standby.version).toBe(standby + 1);
    } finally {
      bag.dispose();
    }
  });
});
