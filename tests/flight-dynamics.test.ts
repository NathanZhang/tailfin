import { loadTestModel } from './glb';
import { Group, PerspectiveCamera } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_SHOTS, METERS_TO_FEET } from '@/config/constants';
import type { FlightDynamicsUpdateInput } from '@/contracts';
import { DEG_TO_RAD, HARD_TERRAIN_FLOOR_M, KT_TO_MPS } from '@/simulation/flight-atmosphere';
import { createFlightModel, type FlightModelFactory } from '@/simulation/flight-model';
import {
  createFlightDynamics,
  type CreateFlightDynamicsOptions,
} from '@/simulation/flight-dynamics';

const fjord = { lat: 68, lon: 13, headingDeg: 90, altM: 6100, label: ' Lofoten ' };
const flights = new Set<ReturnType<typeof createFlightDynamics>>();

function gamepad(
  axes: readonly number[] = [0, 0, 0, 0],
  buttons: { pressed: boolean; value: number }[] = Array.from({ length: 16 }, () => ({
    pressed: false,
    value: 0,
  })),
): Gamepad {
  return {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
    index: 0,
    connected: true,
    timestamp: 0,
    mapping: 'standard',
    axes: [...axes],
    buttons,
    vibrationActuator: null,
  } as unknown as Gamepad;
}

function simulator(
  overrides: Partial<CreateFlightDynamicsOptions> = {},
  makeModel?: FlightModelFactory,
) {
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  vi.stubGlobal('HTMLElement', class extends EventTarget {});
  const frame: FlightDynamicsUpdateInput = {
    dt: 1 / 60,
    elapsed: 0,
    region: 'swiss-alps',
    camera: new PerspectiveCamera(60, 16 / 9),
    cameraMode: 'chase',
    weather: 'sky-clear',
    inCloud: 0,
    turnResponse: 'standard',
    autoLevel: true,
    autopilot: true,
    flaps: 0,
  };
  const onAutopilotChange = vi.fn<(enabled: boolean) => void>((enabled) => {
    frame.autopilot = enabled;
  });
  const flight = createFlightDynamics(
    {
      domElement: new EventTarget() as HTMLElement,
      isPaused: () => false,
      sampleElevation: () => 0,
      onAutopilotChange,
      onCameraModeChange: (mode) => {
        frame.cameraMode = mode;
      },
      onRegionChange: (region) => {
        frame.region = region;
      },
      onFlapsChange: (value) => {
        frame.flaps = value;
      },
      ...overrides,
    },
    makeModel,
  );
  flights.add(flight);
  const key = (code: string, down = true) =>
    events.dispatchEvent(
      Object.assign(new Event(down ? 'keydown' : 'keyup', { cancelable: true }), { code }),
    );
  function step(dt = 1 / 60) {
    frame.dt = dt;
    frame.elapsed += dt;
    return { ...flight.update(frame) };
  }
  return { flight, frame, step, key, onAutopilotChange };
}

afterEach(() => {
  for (const flight of flights) flight.dispose();
  flights.clear();
  vi.unstubAllGlobals();
});

describe('flight dynamics and presentation', () => {
  it.each(['f-35b', 'f-35c'] as const)(
    'flies the %s mesh and chase camera at TAS through an origin shift',
    async (id) => {
      const mesh = await loadTestModel(id);
      const { flight, step, frame, key } = simulator({ initialAircraft: id });
      flight.attachAircraft(mesh, id);
      flight.teleportToGlobalSpawn({ ...fjord, altM: 6000 });
      frame.autopilot = false;
      key('Equal');
      const startX = mesh.position.x;
      let integrated = 0;
      for (let i = 0; i < 1000; i++) {
        const before = flight.getTelemetry().tasKt;
        const after = step(0.2).tasKt;
        integrated += 0.2 * (before + after) * 0.5 * KT_TO_MPS;
      }
      expect(mesh.position.x - startX).toBeCloseTo(integrated, 0);
      key('Equal', false);
      const f = flight.getTelemetry();
      const meters = ((f.tasKt * 1852) / 3600) * 10;
      expect(meters).toBeGreaterThan(4000);
      const start = mesh.position.clone();
      const cameraStart = frame.camera.position.clone();
      const shift = start.clone().setY(0);
      flight.applyOriginShift(shift.x, shift.z);
      for (let i = 0; i < 600; i++) step();
      const end = mesh.getWorldPosition(mesh.position.clone()).add(shift);
      expect(end.distanceTo(start)).toBeCloseTo(meters, 0);
      expect(frame.camera.position.clone().add(shift).distanceTo(cameraStart)).toBeCloseTo(
        meters,
        0,
      );
      expect(mesh.position.toArray()).toEqual([f.posX, f.posY, f.posZ]);
    },
  );

  it('selects before firing and keeps the two F-35B magazines independent', () => {
    const { key, step, flight, onAutopilotChange } = simulator({ initialAircraft: 'f-35b' });
    const tap = (code: string) => {
      key(code);
      key(code, false);
    };
    key('KeyJ');
    expect(step(0.1).cannon?.rounds).toBe(215);
    tap('KeyI');
    for (let i = 0; i < 12; i++) step(0.1);
    expect(step(0.1).weapons).toMatchObject({ selected: 'missile', remaining: 4, phase: 'idle' });
    key('KeyJ', false);
    tap('KeyJ');
    expect(step(0.1).weapons?.phase).toBe('opening');
    for (let i = 0; i < 20; i++) step(0.1);
    const away = step(0.1);
    expect(away.weapons).toMatchObject({ phase: 'idle', remaining: 3 });
    expect(away.cannon?.rounds).toBe(215);
    tap('KeyU');
    expect(step(0.1).weapons?.remaining).toBe(4);
    expect(step(0.1).cannon?.rounds).toBe(215);
    tap('KeyJ');
    step(0.1);
    tap('KeyG');
    expect(step(0.1).weapons).toMatchObject({ safe: true, remaining: 4 });
    expect(onAutopilotChange).not.toHaveBeenCalled();
    flight.reset();
    expect(step().weapons).toMatchObject({ selected: 'gun', phase: 'idle', remaining: 4 });
    flight.attachAircraft(new Group(), 'f-35c');
    tap('KeyI');
    expect(step().weapons).toBeUndefined();
  });

  it('uses straight D-pad up on F-35B without changing AP and cancels on controller loss', () => {
    const pad = gamepad();
    vi.stubGlobal('navigator', { getGamepads: () => [pad.connected ? pad : null] });
    const { step, onAutopilotChange } = simulator({ initialAircraft: 'f-35b' });
    const sample = (...pressed: number[]) => {
      pad.buttons.forEach((button, i) => Object.assign(button, { pressed: pressed.includes(i) }));
      return step(0.1);
    };
    expect(sample(12).weapons?.selected).toBe('gun');
    sample();
    sample(12, 15);
    expect(sample(12).weapons?.selected).toBe('gun');
    sample();
    sample(12, 0);
    expect(sample(12, 0).weapons).toMatchObject({ selected: 'missile', phase: 'idle' });
    sample();
    expect(sample(0).weapons?.phase).toBe('opening');
    Object.assign(pad, { connected: false });
    for (let i = 0; i < 15; i++) step(0.1);
    expect(step().weapons).toMatchObject({ remaining: 4, phase: 'idle' });
    Object.assign(pad, { connected: true });
    sample(0);
    sample();
    for (let i = 0; i < 23; i++) sample(0);
    expect(sample().weapons?.remaining).toBe(3);
    expect(sample(15).weapons?.remaining).toBe(4);
    expect(onAutopilotChange).not.toHaveBeenCalled();
  });

  it('refills only the cannon while preserving the current flight and camera', () => {
    const { flight, step, key, frame } = simulator({ initialAircraft: 'f-35b' });
    flight.teleportToGlobalSpawn(fjord);
    frame.autopilot = false;
    frame.cameraMode = 'cockpit';
    key('KeyJ');
    key('KeyA');
    const { cannon, ...before } = step(0.1);
    expect(cannon?.rounds).toBe(215);
    const pose = { ...flight.getMotion() };
    const view = { ...flight.getView() };
    key('KeyU');
    key('KeyU', false);
    expect(flight.getTelemetry()).toEqual({
      ...before,
      cannon: { ...cannon, rounds: 220, shots: 0 },
    });
    expect(flight.getMotion()).toEqual(pose);
    expect(flight.getView()).toEqual(view);
    expect(step(0.1).cannon?.rounds).toBe(215);
  });

  it('uses the selected motion before the mesh loads and does not restart for a mesh refresh', () => {
    const factory = vi.fn<FlightModelFactory>(createFlightModel);
    const { flight, step, key } = simulator({ initialAircraft: 'a350-1000' }, factory);
    expect(flight.getTelemetry().tasKt).toBeCloseTo(488);
    const pose = flight.getMotion();
    key('KeyA');
    for (let i = 0; i < 40; i++) step();
    expect(pose.bankRightRad).toBeLessThan(0);
    const mesh = new Group();
    flight.attachAircraft(mesh, 'a350-1000');
    expect(factory).toHaveBeenCalledTimes(1);
    expect(mesh.position.toArray()).toEqual([pose.x, pose.y, pose.z]);
    expect(flight.aircraftVelocity.toArray()).toEqual([pose.vx, pose.vy, pose.vz]);
    expect(flight.getMotion()).toBe(pose);
    flight.attachAircraft(mesh, 'sr22t');
    expect(factory).toHaveBeenCalledTimes(2);
    expect(factory.mock.calls[1]![2]?.pose).toBe(pose);
    expect(flight.getMotion()).not.toBe(pose);
    expect(flight.getTelemetry().tasKt).toBeCloseTo(213);
    expect(flight.getMotion().bankRightRad).toBeCloseTo(pose.bankRightRad, 12);
  });

  it('keeps the old rig and motion together on tuning or binding failure, then permits retry', () => {
    const factory = vi.fn<FlightModelFactory>(createFlightModel);
    const { flight, step } = simulator({}, factory);
    const initial = new Group();
    const candidate = new Group();
    flight.attachAircraft(initial, 'sr22t');
    const pose = flight.getMotion();
    const switchModel = () => flight.attachAircraft(candidate, 'a350-1000');
    factory.mockImplementationOnce((profile, env, previous) =>
      createFlightModel({ ...profile, cruiseKt: -1 }, env, previous),
    );
    expect(switchModel).toThrow(RangeError);
    step();
    expect(initial.position.equals(flight.aircraftPosition)).toBe(true);
    expect(candidate.position.length()).toBe(0);
    const binding = vi.spyOn(candidate, 'getObjectByName').mockImplementationOnce(() => {
      throw new Error('Invalid rig');
    });
    expect(switchModel).toThrow('Invalid rig');
    binding.mockRestore();
    step();
    expect(initial.position.equals(flight.aircraftPosition)).toBe(true);
    expect(flight.getMotion()).toBe(pose);
    switchModel();
    expect(flight.getMotion()).not.toBe(pose);
    expect(flight.getTelemetry().tasKt).toBeCloseTo(488);
    expect(candidate.position.equals(flight.aircraftPosition)).toBe(true);
  });

  it('lets the aircraft keep flying under autopilot without claiming the player camera or keys', () => {
    let player = true;
    const { flight, step, key, frame, onAutopilotChange } = simulator({
      isControlled: () => player,
    });
    flight.teleportToGlobalSpawn(fjord);
    frame.camera.position.set(111, 222, 333);
    const camera = frame.camera.clone();
    frame.controlled = false;
    frame.autopilot = false;
    key('KeyA');
    step();
    key('KeyP');
    key('Digit2');
    key('KeyG');
    for (let i = 0; i < 60; i++) step();
    expect(flight.getMotion().x).toBeGreaterThan(100);
    expect(Math.abs(flight.getTelemetry().rollDeg)).toBeLessThan(0.1);
    expect(frame.camera.position.equals(camera.position)).toBe(true);
    expect(frame.camera.quaternion.equals(camera.quaternion)).toBe(true);
    expect(frame.cameraMode).toBe('chase');
    expect(frame.flaps).toBe(0);
    expect(onAutopilotChange).not.toHaveBeenCalled();
    frame.controlled = true;
    frame.autopilot = true;
    step();
    expect(frame.camera.position.equals(camera.position)).toBe(false);
    expect(onAutopilotChange).not.toHaveBeenCalled();
    key('KeyA');
    flight.releaseControls();
    step();
    expect(onAutopilotChange).not.toHaveBeenCalled();
    player = false;
    key('KeyP');
    key('KeyD');
    player = true;
    step();
    expect(onAutopilotChange).not.toHaveBeenCalled();
    key('KeyD');
    step();
    expect(onAutopilotChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('releases a captured drag during a control transfer without a frame in between', () => {
    const domElement = new EventTarget() as HTMLElement;
    const { flight } = simulator({ domElement });
    const pointer = (type: string, clientX: number) =>
      domElement.dispatchEvent(
        Object.assign(new Event(type), { pointerId: 1, button: 0, clientX, clientY: 20 }),
      );
    const initial = flight.getView();
    pointer('pointerdown', 10);
    pointer('pointermove', 45);
    domElement.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 60 }));
    const moved = flight.getView();
    expect(moved.yaw).not.toBe(initial.yaw);
    expect(moved.zoom).not.toBe(initial.zoom);
    flight.releaseControls();
    pointer('pointermove', 95);
    expect(flight.getView()).toEqual(moved);
  });

  it('preserves a global course through a regional label update and a subsequent reset', () => {
    const { flight, frame, step } = simulator();
    flight.teleportToGlobalSpawn(fjord);
    frame.region = 'open-ocean';
    expect(step(0)).toMatchObject({
      region: 'open-ocean',
      activeWaypoint: 'LOFOTEN',
      tourWaypointIndex: null,
    });
    expect(flight.getMotion().x).toBe(0);
    flight.reset();
    expect(flight.getTelemetry().region).toBe('swiss-alps');
    expect(flight.getTelemetry().tourWaypointIndex).toBe(0);
  });

  it('keeps the same point in the viewfinder after an origin shift', () => {
    const { flight, step } = simulator();
    const view = {
      yaw: 0.13,
      pitch: 0.29,
      zoom: 0.75,
      target: { x: 1540, z: -370, elevation: 420, fov: 14 },
    };
    flight.teleportToGlobalSpawn({ ...fjord, view });
    expect(flight.getView()).toEqual(view);
    expect(flight.getAltitudeState()).toMatchObject({ currentAltM: 6100, selectedAltM: 6000 });
    const before = step();
    const saved = flight.getView();
    const attitude = flight.aircraftQuaternion.clone();
    flight.applyOriginShift(1600, -800);
    expect(flight.getTelemetry().posX).toBeCloseTo(before.posX - 1600);
    expect(flight.getTelemetry().posZ).toBeCloseTo(before.posZ + 800);
    expect(flight.aircraftQuaternion.equals(attitude)).toBe(true);
    expect(flight.getView().target?.x).toBeCloseTo(saved.target!.x, 8);
    expect(flight.getView().target?.z).toBeCloseTo(saved.target!.z, 8);
    const resumed = step();
    expect(resumed.headingDeg).toBeCloseTo(90, 2);
    expect(resumed.posX).toBeGreaterThan(before.posX - 1600);
    expect(resumed.activeWaypoint).toBe('LOFOTEN');
    expect(resumed.tourWaypointIndex).toBeNull();
  });
  it('handles a ridge during a descent, then returns to the pilot’s selection', () => {
    let terrain = 0;
    const { flight, step } = simulator({ sampleElevation: () => terrain });
    flight.teleportToGlobalSpawn(fjord);
    expect(flight.setTargetAltitude(4150)).toBe(4000);
    const descent = step(0.2);
    expect(descent.vsiFpm).toBeLessThan(0);
    terrain = 6300;
    const correction = step(0.2);
    expect(correction.aglFt).toBeGreaterThanOrEqual(65 * METERS_TO_FEET);
    expect(correction.vsiFpm).toBeGreaterThanOrEqual(0);
    expect(flight.getAltitudeState()).toMatchObject({
      selectedAltM: 4000,
      msaFloorM: 8000,
      effectiveTargetAltM: 8000,
      msaActive: true,
      mode: 'CLB',
    });
    terrain = 0;
    step();
    expect(flight.getAltitudeState()).toMatchObject({
      selectedAltM: 4000,
      effectiveTargetAltM: 4000,
      msaActive: false,
      mode: 'DES',
    });
  });
  it('uses the regional peak for arrivals and respects a continuous climb request', () => {
    const { flight, step } = simulator({ getMaxElevationNear: () => 4800 });
    flight.teleportToGlobalSpawn({ ...fjord, altM: 4000 });
    expect(flight.aircraftPosition.y).toBe(6000);
    flight.teleportToGlobalSpawn({ ...fjord, altM: 9000, immediate: false });
    expect(flight.getAltitudeState()).toMatchObject({
      currentAltM: 6000,
      selectedAltM: 9000,
      mode: 'CLB',
    });
    const climb = step(0.2);
    expect(climb.vsiFpm).toBeGreaterThan(0);
    expect(climb.posY).toBeLessThan(6100);
  });
  it('gives a manual turn control once and preserves its course on re-engagement', () => {
    const { flight, step, key, onAutopilotChange } = simulator({ initialAircraft: 'sr22t' });
    flight.teleportToGlobalSpawn(fjord);
    key('KeyD');
    step(0);
    expect(onAutopilotChange).not.toHaveBeenCalled();
    for (let i = 0; i < 100; i++) step();
    expect(onAutopilotChange).toHaveBeenCalledExactlyOnceWith(false);
    const turn = step();
    expect(turn.rollDeg).toBeGreaterThan(1);
    expect(turn.headingDeg).toBeGreaterThan(90);
    key('KeyD', false);
    key('KeyP');
    expect(onAutopilotChange).toHaveBeenLastCalledWith(true);
    for (let i = 0; i < 720; i++) step();
    const level = step();
    expect(Math.abs(level.rollDeg)).toBeLessThan(Math.abs(turn.rollDeg));
    expect(Math.abs(level.headingDeg - turn.headingDeg)).toBeLessThan(6);
  });
  it('prevents a stalled frame from advancing an entire second of travel', () => {
    const { flight, step } = simulator();
    flight.teleportToGlobalSpawn(fjord);
    const start = flight.aircraftPosition.clone();
    step(-1);
    expect(flight.aircraftPosition.equals(start)).toBe(true);
    const moved = step(1);
    expect(Math.hypot(moved.posX, moved.posZ)).toBeCloseTo(moved.tasKt * KT_TO_MPS * 0.2, 5);
  });
  it('reinitializes speed and pilot view when changing flight decks without moving the aircraft', () => {
    const { flight, step } = simulator();
    flight.teleportToGlobalSpawn(fjord);
    flight.setCameraMode('cockpit');
    flight.setCockpitLook(160, -85);
    expect(flight.getView().yaw).toBeCloseTo(78 * DEG_TO_RAD);
    expect(flight.getView().pitch).toBeCloseTo(-34 * DEG_TO_RAD);
    const widebody = new Group();
    const fuselage = new Group();
    fuselage.name = 'Airframe';
    // The light aircraft deliberately contains the other model's old detection marker.
    const light = new Group();
    light.add(fuselage);
    const pos = flight.aircraftPosition.clone();
    flight.attachAircraft(widebody, 'a350-1000');
    expect(widebody.position.equals(pos)).toBe(true);
    expect(flight.getView().pitch).toBeCloseTo(-13 * DEG_TO_RAD);
    expect(step(0).tasKt).toBeCloseTo(488);
    flight.attachAircraft(light, 'sr22t');
    expect(step(0).tasKt).toBeCloseTo(213);
    expect(flight.aircraftPosition.equals(pos)).toBe(true);
  });
  it.each(CAMERA_SHOTS)('keeps the $mode camera and telemetry finite in cloud', ({ mode }) => {
    const { flight, frame, step } = simulator();
    frame.cameraMode = mode;
    frame.weather = 'imc-storm';
    frame.inCloud = 1;
    flight.teleportToGlobalSpawn({
      ...fjord,
      headingDeg: 359.9,
      frameDestination: true,
      target: { x: 850, z: -3400, fov: 23, elevation: 700 },
    });
    for (let i = 0; i < 20; i++) step();
    const sample = step();
    expect(sample).toMatchObject({ weather: 'imc-storm', inCloud: 1 });
    expect(
      [
        sample.pitchDeg,
        sample.rollDeg,
        sample.gLoad,
        ...frame.camera.position.toArray(),
        ...frame.camera.projectionMatrix.elements,
      ].every(Number.isFinite),
    ).toBe(true);
    expect(frame.camera.quaternion.length()).toBeCloseTo(1, 7);
    expect(frame.camera.near).toBeGreaterThan(0);
    expect(frame.camera.far).toBeGreaterThan(frame.camera.near);
  });
  it('resets a global flight back to the tour and releases all controls', () => {
    const { flight, frame, step, key } = simulator({ initialAircraft: 'sr22t' });
    frame.region = 'norwegian-fjords';
    expect(step().region).toBe('norwegian-fjords');
    flight.setAutopilot(false);
    flight.setAutopilot(true);
    flight.applyOriginShift(300, 500);
    expect(step().tourWaypointIndex).toBeNull();
    flight.setCameraMode('wing');
    key('KeyG');
    expect(frame.flaps).toBe(0.5);
    key('KeyG');
    expect(frame.flaps).toBe(1);
    key('KeyG');
    expect(frame.flaps).toBe(0);
    flight.reset();
    const home = step();
    expect(home.region).toBe('swiss-alps');
    expect(home.tourWaypointIndex).not.toBeNull();
    expect(frame.cameraMode).toBe('chase');
    flight.dispose();
    key('Digit2');
    expect(frame.cameraMode).toBe('chase');
  });
  it('climbs and descends when the arrow keys are held', () => {
    const { flight, step, key, onAutopilotChange } = simulator();
    const start = flight.getMotion().y;
    key('ArrowDown');
    for (let i = 0; i < 120; i++) step();
    const climbed = flight.getMotion().y;
    expect(climbed).toBeGreaterThan(start + 40);
    expect(flight.getMotion().pitchRad).toBeGreaterThan(0.4);
    expect(onAutopilotChange).toHaveBeenCalledWith(false);
    key('ArrowDown', false);
    key('ArrowUp');
    for (let i = 0; i < 300; i++) step();
    expect(flight.getMotion().y).toBeLessThan(climbed);
    expect(flight.getMotion().pitchRad).toBeLessThan(-0.3);
    key('ArrowUp', false);
  });
  it('keeps chase and wing cameras continuous through a full 360-degree roll', () => {
    for (const mode of ['chase', 'wing'] as const) {
      const { flight, frame, step, key } = simulator({ initialCameraMode: mode });
      frame.cameraMode = mode;
      key('KeyD');
      let maxJump = 0;
      let prevPos = frame.camera.position.clone();
      for (let i = 0; i < 60 * 18; i++) {
        step();
        if (i > 0) maxJump = Math.max(maxJump, frame.camera.position.distanceTo(prevPos));
        prevPos.copy(frame.camera.position);
        expect(frame.camera.position.toArray().every(Number.isFinite)).toBe(true);
        expect(frame.camera.quaternion.toArray().every(Number.isFinite)).toBe(true);
      }
      key('KeyD', false);
      // Camera step per 1/60s frame should stay smooth (no wraparound snap).
      expect(maxJump).toBeLessThan(10);
      flight.dispose();
    }
  });
  it.each([1 / 60, 0.2])(
    'protects the F-35B until conventional gear travel finishes at dt=%s',
    (dt) => {
      const { flight, step, key } = simulator({ initialAircraft: 'f-35b' });
      flight.teleportToGlobalSpawn({ ...fjord, altM: 110, exactAltitude: true });
      key('KeyW');
      for (let i = 0; i < Math.round(3 / dt); i++) step(dt);
      expect(flight.getGearState()).toEqual({ down: false, position: 0 });
      expect(flight.getTelemetry()).toMatchObject({ onGround: false, vsiFpm: 0 });
      expect(Math.abs(flight.getTelemetry().pitchDeg)).toBeLessThan(1);
      expect(flight.getTelemetry().aglFt).toBeCloseTo(HARD_TERRAIN_FLOOR_M * METERS_TO_FEET);
      key('KeyG');
      key('KeyG', false);
      for (let i = 1; i < Math.round(4 / dt); i++) {
        const frame = step(dt);
        expect(frame.gearActual).toBeLessThan(1);
        expect(frame.onGround).toBe(false);
        expect(Math.abs(frame.pitchDeg)).toBeLessThan(1);
        expect(frame.aglFt).toBeCloseTo(HARD_TERRAIN_FLOOR_M * METERS_TO_FEET);
      }
      expect(step(dt).gearActual).toBe(1);
      for (let i = 0; i < Math.round(7 / dt); i++) step(dt);
      expect(flight.getTelemetry()).toMatchObject({ onGround: true, aglFt: 0 });
    },
  );
  it('arrests descent without jumping up when the pilot retracts below the protection height', () => {
    const { flight, step, key } = simulator({ initialAircraft: 'f-35b' });
    flight.toggleGear();
    for (let i = 0; i < 20; i++) step(0.2);
    flight.teleportToGlobalSpawn({ ...fjord, altM: 12, exactAltitude: true });
    const clearance = flight.getTelemetry().aglFt;
    flight.toggleGear();
    key('KeyW');
    for (let i = 0; i < 25; i++) {
      const frame = step(0.2);
      expect(frame.aglFt).toBeCloseTo(clearance);
      expect(frame.onGround).toBe(false);
    }
    expect(flight.getGearState()).toEqual({ down: false, position: 0 });
    key('KeyW', false);
    key('KeyS');
    for (let i = 0; i < 5; i++) step(0.2);
    expect(flight.getTelemetry().aglFt).toBeGreaterThan(clearance);
  });
  it('extends and locks the F-35B gear for STOVL touchdown, then releases it after liftoff', () => {
    const { flight, step, key, frame } = simulator({
      initialAircraft: 'f-35b',
      getStovlConversion: () => 1,
    });
    flight.teleportToGlobalSpawn({ ...fjord, altM: 12, exactAltitude: true });
    for (let i = 0; i < 25; i++) step(0.2);
    expect(frame.autopilot).toBe(false);
    expect(flight.getGearState()).toEqual({ down: true, position: 1 });
    key('Minus');
    for (let i = 0; i < 50; i++) step(0.2);
    key('Minus', false);
    expect(step()).toMatchObject({ aglFt: 0, onGround: true, stall: false });
    flight.toggleGear();
    expect(flight.getGearState().down).toBe(true);
    key('Equal');
    for (let i = 0; i < 40; i++) step(0.2);
    key('Equal', false);
    expect(step().onGround).toBe(false);
    flight.toggleGear();
    expect(step().gearActual).toBeLessThan(1);
  });
  it('starts in cruise and keeps gear travel independent of flap commands', () => {
    const { flight, frame, step, key } = simulator({ initialAircraft: 'a350-1000' });
    expect(flight.getGearState()).toEqual({ down: false, position: 0 });
    key('KeyG');
    key('KeyG', false);
    for (let i = 0; i < 20; i++) step(0.2);
    expect(flight.getGearState()).toEqual({ down: true, position: 1 });
    expect(frame.flaps).toBe(0);
    expect(flight.getTelemetry().flaps).toBe(0);
    key('KeyX');
    expect(frame.flaps).toBe(0.5);
    key('KeyG');
    for (let i = 0; i < 20; i++) step(0.2);
    expect(flight.getGearState()).toEqual({ down: false, position: 0 });
  });
  it('freezes gear when paused, reverses smoothly and resets with the airframe', () => {
    const { flight, step } = simulator({ initialAircraft: 'a350-1000' });
    flight.toggleGear();
    for (let i = 0; i < 120; i++) step();
    const half = flight.getGearState().position;
    expect(half).toBeCloseTo(0.5);
    flight.toggleGear();
    step(0);
    expect(flight.getGearState()).toEqual({ down: false, position: half });
    step();
    expect(flight.getGearState().position).toBeCloseTo(half - 1 / 240, 6);
    flight.reset();
    expect(flight.getGearState().position).toBe(0);
    flight.attachAircraft(new Group(), 'sr22t');
    flight.toggleGear();
    expect(flight.getGearState()).toEqual({ down: true, position: 1 });
    flight.attachAircraft(new Group(), 'a350-1000');
    expect(flight.getGearState()).toEqual({ down: false, position: 0 });
  });
  it('keeps keyboard controls available when gamepads are blocked', () => {
    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
    const { flight, step, key } = simulator();
    key('ArrowLeft');
    for (let i = 0; i < 60; i++) step();
    expect(flight.getMotion().bankRightRad).toBeLessThan(0);
  });
  it('flies with the Xbox left stick and inverts pitch', () => {
    vi.stubGlobal('navigator', { getGamepads: () => [gamepad([0, -1, 0, 0])] });
    const { flight, step } = simulator();
    const start = flight.getMotion().y;
    for (let i = 0; i < 180; i++) step();
    expect(flight.getMotion().pitchRad).toBeLessThan(-0.1);
    expect(flight.getMotion().y).toBeLessThan(start - 1);
  });
  it('looks around with the Xbox right stick', () => {
    vi.stubGlobal('navigator', { getGamepads: () => [gamepad([0, 0, 1, -1])] });
    const { flight, step } = simulator();
    const before = flight.getView();
    for (let i = 0; i < 60; i++) step();
    const after = flight.getView();
    expect(after.yaw).not.toBeCloseTo(before.yaw, 3);
    expect(after.pitch).not.toBeCloseTo(before.pitch, 3);
  });
  it('maps Xbox buttons to autopilot, flaps, gear and camera', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    vi.stubGlobal('navigator', { getGamepads: () => [gamepad([0, 0, 0, 0], buttons)] });
    const { flight, frame, step, onAutopilotChange } = simulator({
      initialAircraft: 'a350-1000',
    });
    step();
    for (const index of [12, 1, 2, 3]) buttons[index] = { pressed: true, value: 1 };
    step();
    expect(frame.flaps).toBe(0.5);
    expect(frame.cameraMode).not.toBe('chase');
    expect(onAutopilotChange).toHaveBeenCalledWith(false);
    expect(onAutopilotChange).toHaveBeenCalledTimes(1);
    const first = flight.getGearState();
    expect(first.down).toBe(true);
    step();
    expect(flight.getGearState().position).toBeGreaterThan(first.position);
    expect(onAutopilotChange).toHaveBeenCalledTimes(1);
  });
  it('uses F-35B gamepad D-pad left to level and D-pad right to reload cannon', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    vi.stubGlobal('navigator', { getGamepads: () => [gamepad([0, 0, 0, 0], buttons)] });
    const { flight, frame, step, key } = simulator({ initialAircraft: 'f-35b' });
    flight.teleportToGlobalSpawn(fjord);
    frame.autopilot = false;
    frame.autoLevel = false;
    step();
    // Bank the aircraft and fire a short burst.
    key('KeyD');
    key('KeyJ');
    for (let i = 0; i < 30; i++) step();
    key('KeyD', false);
    key('KeyJ', false);
    const banked = step();
    expect(banked.rollDeg).toBeGreaterThan(10);
    expect(banked.cannon?.rounds).toBeLessThan(220);

    // D-pad right refills the cannon to 220 rounds without resetting flight.
    buttons[15] = { pressed: true, value: 1 };
    const reloaded = step();
    buttons[15] = { pressed: false, value: 0 };
    expect(reloaded.cannon?.rounds).toBe(220);

    // D-pad left levels the wings even with autoLevel turned off.
    buttons[14] = { pressed: true, value: 1 };
    for (let i = 0; i < 180; i++) step();
    buttons[14] = { pressed: false, value: 0 };
    expect(Math.abs(step().rollDeg)).toBeLessThan(1);
  });
});
