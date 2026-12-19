import { describe, expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { Quaternion, Vector3 } from 'three/webgpu';
import { updateWingLights } from '@/atmosphere/wing-lights';
import { listenerMix } from '@/audio/listener-mix';
import {
  cameraLabel,
  isCabinView,
  resolveCamera,
  type CameraProfile,
} from '@/config/camera-profiles';
import { CAMERA_SHOTS } from '@/config/constants';
import {
  aircraftName,
  cockpitView,
  DEFAULT_AIRCRAFT,
  FLEET,
  supportsCamera,
  type AircraftId,
} from '@/config/fleet.catalog';

const instruments = {
  iasKt: 190,
  rpm: 2000,
  throttle: 0.8,
  stall: true,
  weather: 'thunderstorm',
} as const;
const exteriorOnly: CameraProfile = {
  ...FLEET[DEFAULT_AIRCRAFT].camera,
  cockpit: null,
  wing: null,
};

describe('Vehicle presentation', () => {
  it.each(Object.keys(FLEET) as AircraftId[])(
    'keeps %s camera, audio and menu capabilities aligned',
    (id) => {
      const { camera, audio, effects, model } = FLEET[id];
      expect(aircraftName(id)).toContain(model);
      expect(effects.shadowHalfExtentM).toBeGreaterThan(0);
      expect(audio.windRangeKt).toBeGreaterThan(0);
      const rotors = FLEET[id].assets.requiredNodes.filter((name) => name.startsWith('Rotor_'));
      // The fighter's fan is enclosed in the fuselage and has no visible rotor mesh.
      expect(audio.turbofans?.stationsM.length ?? 0).toBe(id === 'f-35c' ? 1 : rotors.length);
      expect(camera.formationSpanM).toBeGreaterThan(0);
      for (const { mode } of CAMERA_SHOTS) {
        const enabled = (mode !== 'wing' && mode !== 'cockpit') || camera[mode] !== null;
        expect(supportsCamera(id, mode)).toBe(enabled);
        expect(resolveCamera(camera, mode)).toBe(enabled ? mode : 'chase');
        const listener = listenerMix(id, mode, instruments, 0.7, 0.4);
        expect(listener.mode).toBe(enabled ? mode : 'chase');
        expect(listener.cabin).toBe(
          enabled && (mode === 'cockpit' || (mode === 'wing' && camera.wing?.kind === 'window')),
        );
        expect(listener.profile).toBe(audio);
        expect(cockpitView(id, mode)).toBe(mode === 'cockpit' ? camera.cockpit : null);
      }
    },
  );

  it('keeps the wing and window on the same key with different labels and acoustic isolation', () => {
    const light = FLEET.sr22t.camera;
    const heavy = FLEET['a350-1000'].camera;
    expect(cameraLabel(light, 'wing')).toBe('wing');
    expect(cameraLabel(heavy, 'wing')).toBe('window');
    const hybrid = { ...light, wing: heavy.wing };
    expect(isCabinView(hybrid, 'wing')).toBe(true);
    for (const mode of ['cockpit', 'wing'] as const) {
      expect(cameraLabel(exteriorOnly, mode)).toBe('chase');
      expect(isCabinView(exteriorOnly, mode)).toBe(false);
    }
  });

  it('detaches engines, stall alerts and the windshield while retaining ambient weather', () => {
    expect(cockpitView(null, 'cockpit')).toBeNull();
    const detached = listenerMix(null, 'cockpit', instruments, 0.61, 1);
    expect(detached).toMatchObject({
      profile: null,
      cabin: false,
      throttle: 0,
      rpm: 0,
      stall: false,
      rain: 0.61,
      mode: 'chase',
    });
    expect(detached.speed * detached.windGain).toBeGreaterThan(0);
    const imcRain = listenerMix(null, 'wing', { ...instruments, weather: 'imc-storm' }, 0, 0).rain;
    const clearRain = listenerMix(
      null,
      'wing',
      { ...instruments, weather: 'sky-clear' },
      0,
      0,
    ).rain;
    expect(imcRain).toBeGreaterThan(0.7);
    expect(imcRain).toBeLessThanOrEqual(1);
    expect(clearRain).toBe(0);
    const attached = listenerMix(DEFAULT_AIRCRAFT, 'chase', instruments, 0, 0);
    expect(attached).toMatchObject({ stall: true, rpm: 2000, throttle: 0.8 });
  });

  it('rotates light mounts with the vehicle and clears strobe and navigation light spill on exit', () => {
    const uniforms = {
      uWingLights: uniform(0),
      uStrobePulse: uniform(0),
      uPortWingPos: uniform(new Vector3()),
      uStbdWingPos: uniform(new Vector3()),
    };
    const pose = {
      elapsed: 0,
      attitude: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
      aircraftPos: new Vector3(102, 4000, -15),
    };
    const lights = { rightM: 8, upM: 1, aftM: 2 };
    updateWingLights(lights, pose, uniforms);
    expect(uniforms.uPortWingPos.value.distanceTo(new Vector3(104, 4001, -7))).toBeLessThan(1e-9);
    expect(uniforms.uStbdWingPos.value.distanceTo(new Vector3(104, 4001, -23))).toBeLessThan(1e-9);
    expect(uniforms.uWingLights.value).toBe(1);
    expect(uniforms.uStrobePulse.value).toBe(1);
    updateWingLights(lights, { ...pose, elapsed: 0.25 }, uniforms);
    expect(uniforms.uStrobePulse.value).toBe(0);
    updateWingLights(lights, { ...pose, elapsed: 1.4 }, uniforms);
    const earlyDecay = uniforms.uStrobePulse.value;
    updateWingLights(lights, { ...pose, elapsed: 1.42 }, uniforms);
    const lateDecay = uniforms.uStrobePulse.value;
    expect(earlyDecay).toBeGreaterThan(0);
    expect(earlyDecay).toBeLessThan(1);
    expect(lateDecay).toBeGreaterThan(0);
    expect(lateDecay).toBeLessThan(earlyDecay);
    updateWingLights(null, pose, uniforms);
    expect(uniforms.uWingLights.value).toBe(0);
    expect(uniforms.uStrobePulse.value).toBe(0);
  });
});
