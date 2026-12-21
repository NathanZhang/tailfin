import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasStandardGamepad, readGamepadState } from '@/simulation/gamepad-input';

function pad(options: {
  axes?: readonly number[];
  buttons?: readonly { pressed?: boolean; value?: number }[];
  connected?: boolean;
  mapping?: GamepadMappingType;
}): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, index) => {
    const button = options.buttons?.[index] ?? {};
    return {
      pressed: button.pressed ?? (button.value ?? 0) >= 0.5,
      touched: false,
      value: button.value ?? (button.pressed ? 1 : 0),
    };
  });
  return {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
    index: 0,
    connected: options.connected ?? true,
    timestamp: 0,
    mapping: options.mapping ?? 'standard',
    axes: options.axes ?? [0, 0, 0, 0],
    buttons,
    vibrationActuator: null,
  } as unknown as Gamepad;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Xbox / standard gamepad input', () => {
  it('ignores missing or disconnected controllers', () => {
    expect(readGamepadState([])).toBeNull();
    expect(readGamepadState([null])).toBeNull();
    expect(readGamepadState([pad({ connected: false })])).toBeNull();
  });

  it('survives a blocked Gamepad API and finds a standard device after an unmapped one', () => {
    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new DOMException('Blocked by embedding policy', 'SecurityError');
      },
    });
    expect(readGamepadState()).toBeNull();
    expect(hasStandardGamepad()).toBe(false);
    const other = pad({ mapping: '', axes: [0, -1] });
    expect(readGamepadState([other])).toBeNull();
    vi.stubGlobal('navigator', { getGamepads: () => [other, pad({})] });
    expect(hasStandardGamepad()).toBe(true);
    expect(readGamepadState()?.pitchAxis).toBe(0);
  });

  it('preserves analog resolution outside the dead zone and bounds faulty samples', () => {
    const sample = (y: number) => readGamepadState([pad({ axes: [0, y] })])!.pitchAxis;
    expect(sample(Number.NaN)).toBe(0);
    expect(sample(0.12)).toBe(0);
    expect(sample(0.121)).toBeGreaterThan(0);
    expect(sample(0.121)).toBeLessThan(sample(0.5));
    expect(sample(0.5)).toBeLessThan(sample(1));
    expect(sample(-1.1)).toBe(-1);
  });

  it('reads sticks, applies a deadzone, inverts pitch, and leaves the right stick for camera look', () => {
    const state = readGamepadState([pad({ axes: [0.8, -0.7, 0.5, -0.25] })]);
    expect(state).not.toBeNull();
    expect(state!.rollAxis).toBeCloseTo((0.8 - 0.12) / 0.88, 6);
    expect(state!.pitchAxis).toBeCloseTo(-((0.7 - 0.12) / 0.88), 6);
    expect(state!.rudderAxis).toBe(0);
    expect(state!.lookX).toBeCloseTo((0.5 - 0.12) / 0.88, 6);
    expect(state!.lookY).toBeCloseTo(-((0.25 - 0.12) / 0.88), 6);

    const down = readGamepadState([pad({ axes: [0, 0.7, 0, 0] })])!;
    expect(down.pitchAxis).toBeGreaterThan(0);

    const centered = readGamepadState([pad({ axes: [0.05, -0.08, 0.1, 0] })])!;
    expect(centered.rollAxis).toBe(0);
    expect(centered.pitchAxis).toBe(0);
    expect(centered.rudderAxis).toBe(0);
    expect(centered.lookX).toBe(0);
    expect(centered.lookY).toBe(0);
  });

  it('reads analog triggers as throttle and maps button presses', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    buttons[7] = { pressed: false, value: 1 };
    buttons[6] = { pressed: false, value: 0.2 };
    buttons[0] = { pressed: true, value: 1 };
    buttons[2] = { pressed: false, value: 0.8 };
    const state = readGamepadState([pad({ buttons })])!;
    expect(state.throttleAxis).toBeCloseTo(1 - (0.2 - 0.04) / 0.96, 6);
    expect(state.cannon).toBe(true);
    expect(state.autopilot).toBe(false);
    expect(state.flaps).toBe(false);
    expect(state.gear).toBe(true);

    buttons[0] = { pressed: false, value: 0 };
    buttons[12] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons })])).toMatchObject({ autopilot: true, cannon: false });

    const brake = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    brake[6] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons: brake })])!.throttleAxis).toBe(-1);
  });

  it('maps shoulder buttons and the D-pad to yaw, or reserves D-pad left/right when dpadYaw is disabled', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    buttons[5] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons })])!.rudderAxis).toBe(1);
    buttons[4] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons })])!.rudderAxis).toBe(0);
    buttons[4] = { pressed: false, value: 0 };
    buttons[14] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons })])!.rudderAxis).toBe(0);
    buttons[5] = { pressed: false, value: 0 };
    expect(readGamepadState([pad({ buttons })])!.rudderAxis).toBe(-1);

    expect(readGamepadState([pad({ buttons })], { dpadYaw: false })).toMatchObject({
      rudderAxis: 0,
      level: true,
      dpadLeft: true,
      dpadRight: false,
    });
    buttons[14] = { pressed: false, value: 0 };
    buttons[15] = { pressed: true, value: 1 };
    buttons[5] = { pressed: true, value: 1 };
    expect(readGamepadState([pad({ buttons })], { dpadYaw: false })).toMatchObject({
      rudderAxis: 1,
      level: false,
      dpadLeft: false,
      dpadRight: true,
    });
  });
});
