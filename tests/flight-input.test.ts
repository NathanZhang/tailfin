import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindFlightInputListeners, readManualFlightAxes } from '@/simulation/flight-input';

function controls(options: { hasWeapons?: () => boolean } = {}) {
  class FocusTarget extends EventTarget {
    tagName = 'BODY';
    closest(): FocusTarget | null {
      return null;
    }
  }
  const events = new FocusTarget();
  const canvas = Object.assign(new EventTarget() as HTMLElement, {
    setPointerCapture: vi.fn<(pointerId: number) => void>(),
    releasePointerCapture: vi.fn<(pointerId: number) => void>(),
  });
  let cockpit = false;
  let paused = false;
  let controlled = true;
  vi.stubGlobal('window', events);
  vi.stubGlobal('HTMLElement', FocusTarget);
  type Bindings = Parameters<typeof bindFlightInputListeners>[0];
  const actions = {
    onSelectCameraMode: vi.fn<Bindings['onSelectCameraMode']>(),
    onToggleAutopilot: vi.fn<Bindings['onToggleAutopilot']>(),
    onCycleFlaps: vi.fn<Bindings['onCycleFlaps']>(),
    onAircraftAction: vi.fn<NonNullable<Bindings['onAircraftAction']>>(),
    onCycleWeapon: vi.fn<NonNullable<Bindings['onCycleWeapon']>>(),
    onReloadWeapon: vi.fn<NonNullable<Bindings['onReloadWeapon']>>(),
    onPointerDrag: vi.fn<Bindings['onPointerDrag']>(),
    onWheelZoom: vi.fn<Bindings['onWheelZoom']>(),
  };
  const input = bindFlightInputListeners({
    domElement: canvas,
    isDisposed: () => false,
    isControlled: () => controlled,
    isPaused: () => paused,
    getCameraMode: () => (cockpit ? 'cockpit' : 'chase'),
    ...options,
    ...actions,
  });
  const key = (type: 'keydown' | 'keyup', code: string, repeat = false) =>
    events.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat }));
  return {
    input,
    actions,
    key,
    events,
    canvas,
    pointer: (type: string, pointerId: number, clientX = 0, clientY = 0, button = 0) =>
      canvas.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY, button })),
    transferControl: (active: boolean) => {
      controlled = active;
    },
    enterCockpit: () => {
      cockpit = true;
    },
    pause: (active: boolean) => {
      paused = active;
    },
  };
}

function connectGamepad(axes = [0, 0]) {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  const device = { index: 0, connected: true, mapping: 'standard', axes, buttons };
  vi.stubGlobal('navigator', { getGamepads: () => [device] });
  return device;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('flight input sampling', () => {
  it('maps W/S and the arrow keys to pitch, with throttle on = and -', () => {
    const keys = (...codes: string[]) => new Set(codes);
    for (const code of ['ArrowDown', 'KeyS'])
      expect(readManualFlightAxes(keys(code))).toMatchObject({
        pitchAxis: 1,
        throttleAxis: 0,
      });
    for (const code of ['ArrowUp', 'KeyW'])
      expect(readManualFlightAxes(keys(code))).toMatchObject({
        pitchAxis: -1,
        throttleAxis: 0,
      });
    expect(readManualFlightAxes(keys('ArrowDown', 'KeyS')).pitchAxis).toBe(1);
    expect(readManualFlightAxes(keys('ArrowUp', 'KeyW')).pitchAxis).toBe(-1);
    expect(readManualFlightAxes(keys('ArrowUp', 'ArrowDown')).pitchAxis).toBe(0);
    expect(readManualFlightAxes(keys('KeyW', 'KeyS')).pitchAxis).toBe(0);
    expect(readManualFlightAxes(keys('Equal'))).toMatchObject({
      pitchAxis: 0,
      throttleAxis: 1,
    });
    expect(readManualFlightAxes(keys('Minus'))).toMatchObject({
      pitchAxis: 0,
      throttleAxis: -1,
    });
    expect(readManualFlightAxes(keys('KeyA', 'KeyD')).rollAxis).toBe(0);
  });

  it('accepts one aircraft action per live key press and preserves paste', () => {
    const { input, key, actions, events, pause, transferControl } = controls();
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
      events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyV', [modifier]: true }));
    }
    pause(true);
    key('keydown', 'KeyV');
    pause(false);
    transferControl(false);
    key('keydown', 'KeyV');
    transferControl(true);
    expect(actions.onAircraftAction).not.toHaveBeenCalled();
    key('keydown', 'KeyV');
    key('keydown', 'KeyV', true);
    key('keyup', 'KeyV');
    expect(actions.onAircraftAction).toHaveBeenCalledTimes(1);
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    input.dispose();
  });

  it('separates D-pad down from pitch and rejects held, paused and diagonal wake-ups', () => {
    const device = connectGamepad([0, -1]);
    const { input, actions, pause } = controls();
    const sample = (...pressed: number[]) => {
      device.buttons.forEach((button, i) => {
        button.pressed = pressed.includes(i);
      });
      return input.sampleGamepad();
    };
    expect(sample(13).pitchAxis).toBe(-1);
    sample(13);
    sample();
    expect(sample(13, 14).rudderAxis).toBe(-1);
    sample(13);
    sample();
    pause(true);
    sample(13);
    pause(false);
    sample(13);
    sample();
    expect(actions.onAircraftAction).not.toHaveBeenCalled();
    device.axes[1] = 1;
    expect(sample(13, 4)).toMatchObject({ pitchAxis: 1, rudderAxis: -1 });
    sample(13);
    sample();
    sample(13);
    expect(actions.onAircraftAction).toHaveBeenCalledTimes(2);
    input.dispose();
  });

  it('reloads once per U press while leaving R and browser shortcuts alone', () => {
    const { input, actions, key, events, transferControl } = controls();
    key('keydown', 'KeyR');
    events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyU', ctrlKey: true }));
    transferControl(false);
    key('keydown', 'KeyU');
    transferControl(true);
    expect(actions.onReloadWeapon).not.toHaveBeenCalled();
    key('keydown', 'KeyU');
    key('keydown', 'KeyU', true);
    key('keyup', 'KeyU');
    expect(actions.onReloadWeapon).toHaveBeenCalledTimes(1);
    expect(input.sampleKeys(0.1).size).toBe(0);
    input.dispose();
  });

  it('accepts I once per press on the F-35B and drops any previous trigger tap', () => {
    const { input, actions, key, pause } = controls({ hasWeapons: () => true });
    pause(true);
    key('keydown', 'KeyI');
    pause(false);
    key('keydown', 'KeyJ');
    key('keyup', 'KeyJ');
    key('keydown', 'KeyI');
    key('keydown', 'KeyI', true);
    expect(actions.onCycleWeapon).toHaveBeenCalledOnce();
    expect(input.sampleKeys(0.1).has('KeyJ')).toBe(false);
    key('keydown', 'KeyP');
    expect(actions.onToggleAutopilot).toHaveBeenCalledOnce();
    input.dispose();
  });

  it('samples fire taps once, and drops held input on blur, pause and gamepad loss', () => {
    const device = connectGamepad();
    const { input, actions, key, events, pause } = controls();
    key('keydown', 'KeyJ');
    key('keyup', 'KeyJ');
    expect(input.sampleKeys(0.01).has('KeyJ')).toBe(true);
    expect(input.sampleKeys(0.01).has('KeyJ')).toBe(false);
    key('keydown', 'KeyJ');
    events.dispatchEvent(new Event('blur'));
    expect(input.sampleKeys(0.01).has('KeyJ')).toBe(false);
    events.dispatchEvent(new Event('focus'));
    const fire = device.buttons[0]!;
    fire.pressed = true;
    expect(input.sampleGamepad().fire).toBe(false);
    fire.pressed = false;
    input.sampleGamepad();
    fire.pressed = true;
    expect(input.sampleGamepad().fire).toBe(true);
    expect(input.sampleGamepad().fire).toBe(true);
    pause(true);
    expect(input.sampleGamepad().fire).toBe(false);
    pause(false);
    expect(input.sampleGamepad().fire).toBe(false);
    fire.pressed = false;
    input.sampleGamepad();
    device.buttons[14]!.pressed = fire.pressed = true;
    expect(input.sampleGamepad()).toMatchObject({ rudderAxis: -1, fire: true });
    device.buttons[14]!.pressed = false;
    expect(input.sampleGamepad().fire).toBe(true);
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();
    device.connected = false;
    expect(input.sampleGamepad().fire).toBe(false);
    device.connected = true;
    expect(input.sampleGamepad().fire).toBe(false);
    input.dispose();
  });

  it('samples simultaneous taps on the physical pitch, roll and throttle keys once', () => {
    const { input, key } = controls();
    for (const code of ['KeyW', 'KeyD', 'Minus']) {
      key('keydown', code);
      key('keyup', code);
    }
    expect(readManualFlightAxes(input.sampleKeys(1 / 60))).toMatchObject({
      pitchAxis: -1,
      rollAxis: 1,
      throttleAxis: -1,
      rudderAxis: 0,
    });
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    input.dispose();
  });

  it('keeps keyboard control when the hosting page blocks controller access', () => {
    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
    const { input, key } = controls();
    key('keydown', 'ArrowUp');
    expect(readManualFlightAxes(input.sampleKeys(1 / 60), input.sampleGamepad()).pitchAxis).toBe(
      -1,
    );
    input.dispose();
  });

  it('ignores D-pad up on a diagonal until a fresh press', () => {
    const { buttons } = connectGamepad();
    const { input, actions } = controls();
    input.sampleGamepad();
    buttons[12]!.pressed = buttons[15]!.pressed = true;
    expect(input.sampleGamepad()).toMatchObject({ rudderAxis: 1, fire: false });
    buttons[15]!.pressed = false;
    input.sampleGamepad();
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();
    buttons[12]!.pressed = false;
    input.sampleGamepad();
    buttons[12]!.pressed = true;
    expect(input.sampleGamepad().fire).toBe(false);
    expect(actions.onToggleAutopilot).toHaveBeenCalledOnce();
    input.dispose();
  });

  it('does not toggle on a controller wake-up, reconnection or device switch', () => {
    const device = connectGamepad([0, 1]);
    const button = device.buttons[12]!;
    button.pressed = true;
    const { input, actions } = controls();
    expect(input.sampleGamepad().pitchAxis).toBe(1);
    device.connected = false;
    expect(input.sampleGamepad().pitchAxis).toBe(0);
    device.connected = true;
    input.sampleGamepad();
    button.pressed = false;
    input.sampleGamepad();
    device.index++;
    button.pressed = true;
    input.sampleGamepad();
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();
    button.pressed = false;
    input.sampleGamepad();
    button.pressed = true;
    input.sampleGamepad();
    input.sampleGamepad();
    expect(actions.onToggleAutopilot).toHaveBeenCalledOnce();
    input.dispose();
  });

  it('ignores flight input inside a dialog, while paused or after a window blur', () => {
    const button = connectGamepad([0, 1]).buttons[12]!;
    const { input, actions, events, key, pause } = controls();
    vi.stubGlobal('document', { activeElement: events });
    input.sampleGamepad();
    const dialog = vi.spyOn(events, 'closest').mockReturnValue(events);
    events.dispatchEvent(new Event('focusin'));
    key('keydown', 'KeyP');
    button.pressed = true;
    expect(input.sampleGamepad().pitchAxis).toBe(0);
    dialog.mockRestore();
    expect(input.sampleGamepad().pitchAxis).toBe(1);
    pause(true);
    for (const code of ['KeyP', 'KeyG', 'KeyX']) key('keydown', code);
    expect(input.sampleGamepad().pitchAxis).toBe(0);
    pause(false);
    events.dispatchEvent(new Event('blur'));
    expect(input.sampleGamepad().pitchAxis).toBe(0);
    events.dispatchEvent(new Event('focus'));
    expect(input.sampleGamepad().pitchAxis).toBe(1);
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();
    expect(actions.onCycleFlaps).not.toHaveBeenCalled();
    input.dispose();
  });

  it('maps F-35B D-pad left to level and D-pad right to reload the selected weapon while ignoring wake-up, pause and diagonals', () => {
    const device = connectGamepad();
    const { input, actions, pause } = controls({ hasWeapons: () => true });
    const sample = (...pressed: number[]) => {
      device.buttons.forEach((button, i) => {
        button.pressed = pressed.includes(i);
      });
      return input.sampleGamepad();
    };
    // Wake-up with D-pad left/right held must not trigger level or reload.
    expect(sample(14, 15)).toMatchObject({ rudderAxis: 0, level: false });
    expect(actions.onReloadWeapon).not.toHaveBeenCalled();
    sample();

    // Diagonal press with D-pad up must not trigger level, reload or autopilot.
    expect(sample(12, 14)).toMatchObject({ rudderAxis: 0, level: false });
    expect(sample(14)).toMatchObject({ rudderAxis: 0, level: false });
    sample();
    expect(sample(12, 15)).toMatchObject({ rudderAxis: 0, level: false });
    sample(15);
    sample();
    expect(actions.onReloadWeapon).not.toHaveBeenCalled();
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();

    // Fresh straight D-pad left holds level without yaw, and shoulder buttons still yaw.
    expect(sample(14, 5)).toMatchObject({ rudderAxis: 1, level: true });
    expect(sample(14)).toMatchObject({ rudderAxis: 0, level: true });
    pause(true);
    expect(sample(14)).toMatchObject({ rudderAxis: 0, level: false });
    pause(false);
    expect(sample(14)).toMatchObject({ rudderAxis: 0, level: false });
    sample();

    // Fresh straight D-pad right reloads fire once per press without yaw.
    expect(sample(15)).toMatchObject({ rudderAxis: 0, level: false });
    expect(sample(15)).toMatchObject({ rudderAxis: 0, level: false });
    expect(actions.onReloadWeapon).toHaveBeenCalledTimes(1);
    sample();
    sample(15);
    expect(actions.onReloadWeapon).toHaveBeenCalledTimes(2);
    input.dispose();
  });

  it('merges analog gamepad axes with keyboard controls', () => {
    const gamepad = { rollAxis: 0.5, pitchAxis: -0.75, rudderAxis: 0.25, throttleAxis: 0.4 };
    expect(readManualFlightAxes(new Set(['KeyA']), gamepad)).toMatchObject({
      level: false,
      rollAxis: -0.5,
      pitchAxis: -0.75,
      rudderAxis: 0.25,
      throttleAxis: 0.4,
    });
    expect(readManualFlightAxes(new Set(), { ...gamepad, level: true })).toMatchObject({
      ...gamepad,
      level: true,
    });
    expect(readManualFlightAxes(new Set(), gamepad)).toMatchObject(gamepad);
  });

  it('releases queued controls and leaves keyboard, pointer and wheel to the new player', () => {
    const { input, key, actions, canvas, pointer, transferControl } = controls();
    key('keydown', 'KeyA');
    pointer('pointerdown', 5);
    transferControl(false);
    pointer('pointermove', 5, 10, 15);
    pointer('pointerdown', 7);
    expect(key('keydown', 'ArrowRight')).toBe(true);
    key('keydown', 'KeyP');
    key('keydown', 'Digit3');
    key('keydown', 'KeyG');
    expect(
      canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 60 })),
    ).toBe(true);
    expect(canvas.setPointerCapture).toHaveBeenCalledExactlyOnceWith(5);
    expect(canvas.releasePointerCapture).toHaveBeenCalledExactlyOnceWith(5);
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    transferControl(true);
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
    key('keydown', 'KeyP');
    expect(actions.onToggleAutopilot).toHaveBeenCalledOnce();
    input.dispose();
  });
  it('ignores IME composition for flight, navigation keys and one-shot actions', () => {
    const { events, input, actions, key } = controls();
    for (const code of ['ArrowLeft', 'KeyA', 'KeyP', 'KeyG', 'Digit2']) {
      const accepted = events.dispatchEvent(
        Object.assign(new Event('keydown', { cancelable: true }), { code, isComposing: true }),
      );
      expect(accepted, code).toBe(true);
    }
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    expect(actions.onSelectCameraMode).not.toHaveBeenCalled();
    expect(actions.onToggleAutopilot).not.toHaveBeenCalled();
    expect(actions.onCycleFlaps).not.toHaveBeenCalled();
    key('keydown', 'Digit2');
    expect(actions.onSelectCameraMode).toHaveBeenCalledOnce();
    input.dispose();
  });
  it('leaves modified shortcuts to the browser and accepts physical keys on non-Latin layouts', () => {
    const { input, actions, events, key } = controls();
    for (const modifier of ['metaKey', 'ctrlKey', 'altKey']) {
      events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyP', [modifier]: true }));
    }
    events.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyP', key: 'з' }));
    key('keydown', 'KeyP', true);
    key('keydown', 'KeyG');
    key('keydown', 'Digit0');
    key('keydown', 'Digit7');
    expect(actions.onSelectCameraMode).toHaveBeenCalledExactlyOnceWith('formation');
    expect(actions.onToggleAutopilot).toHaveBeenCalledOnce();
    expect(actions.onCycleFlaps).toHaveBeenCalledOnce();
    expect(key('keydown', 'ArrowDown')).toBe(false);
    expect(key('keydown', 'ArrowUp')).toBe(false);
    input.dispose();
  });
  it('keeps a drag with its first pointer and ignores stale movement after capture loss', () => {
    const { input, actions, canvas, pointer } = controls();
    pointer('pointerdown', 3, 50, 100, 2);
    pointer('pointerdown', 1, 51, 74);
    pointer('pointerdown', 2, 141, 480);
    pointer('pointermove', 2, 155, 481);
    pointer('pointerup', 2);
    pointer('pointermove', 1, 49, 84);
    pointer('lostpointercapture', 1);
    pointer('pointermove', 1, 50, 87);
    expect(canvas.setPointerCapture).toHaveBeenCalledExactlyOnceWith(1);
    expect(actions.onPointerDrag).toHaveBeenCalledExactlyOnceWith(-2, 10);
    input.dispose();
  });
  it('releases a drag on cancel, focus loss or disposal even when synthetic capture fails', () => {
    const { input, actions, events, pointer, canvas } = controls();
    canvas.setPointerCapture.mockImplementationOnce(() => {
      throw new Error('Synthetic event');
    });
    canvas.releasePointerCapture.mockImplementationOnce(() => {
      throw new Error('Not captured');
    });
    pointer('pointerdown', 1);
    pointer('pointermove', 1, 13, 22);
    pointer('pointercancel', 1);
    pointer('pointermove', 1, 18, 40);
    pointer('pointerdown', 4);
    events.dispatchEvent(new Event('blur'));
    pointer('pointermove', 4, 65, 81);
    pointer('pointerdown', 6);
    input.dispose();
    pointer('pointerdown', 7);
    pointer('pointermove', 7, 50, 90);
    expect(canvas.releasePointerCapture.mock.calls).toEqual([[1], [4], [6]]);
    expect(actions.onPointerDrag).toHaveBeenCalledExactlyOnceWith(13, 22);
  });
  it('only captures the wheel for exterior views while bound', () => {
    const { canvas, actions, input, enterCockpit } = controls();
    const wheel = () =>
      canvas.dispatchEvent(
        Object.assign(new Event('wheel', { cancelable: true }), { deltaY: -128 }),
      );
    expect(wheel()).toBe(false);
    enterCockpit();
    expect(wheel()).toBe(true);
    input.dispose();
    expect(wheel()).toBe(true);
    expect(actions.onWheelZoom).toHaveBeenCalledExactlyOnceWith(-128);
  });
  it('keeps a short tap for one simulation step even across a zero-time redraw', () => {
    const { input, key } = controls();
    key('keydown', 'KeyD');
    key('keyup', 'KeyD');
    input.sampleKeys(0);
    expect(input.sampleKeys(1 / 30).has('KeyD')).toBe(true);
    expect(input.sampleKeys(1 / 30).size).toBe(0);
    input.dispose();
  });
  it('discards queued turns when focus moves into a text field', () => {
    const { input, key, events } = controls();
    key('keydown', 'KeyD');
    events.tagName = 'INPUT';
    events.dispatchEvent(new Event('focusin'));
    key('keydown', 'KeyA');
    events.tagName = 'BODY';
    expect(input.sampleKeys(1 / 60).size).toBe(0);
    input.dispose();
  });
  it('does not replay a paused tap or a held key after leaving the window', () => {
    const { input, key, events, pause } = controls();
    key('keydown', 'KeyA');
    pause(true);
    input.sampleKeys(0);
    key('keydown', 'KeyE');
    key('keyup', 'KeyE');
    pause(false);
    expect(input.sampleKeys(1 / 30).size).toBe(0);
    key('keydown', 'ArrowLeft');
    events.dispatchEvent(new Event('blur'));
    key('keydown', 'ArrowLeft', true);
    expect(input.sampleKeys(1 / 30).size).toBe(0);
    key('keydown', 'KeyQ');
    input.clear();
    expect(input.sampleKeys(1 / 30).size).toBe(0);
    input.dispose();
    key('keydown', 'KeyD');
    expect(input.sampleKeys(1 / 30).size).toBe(0);
  });
});
