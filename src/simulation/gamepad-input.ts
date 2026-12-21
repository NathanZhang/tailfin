import { STANDARD_PAD as pad } from '@/config/flight-controls';
import { clamp } from './flight-atmosphere';

export interface GamepadFlightAxes {
  readonly rollAxis: number;
  readonly pitchAxis: number;
  readonly rudderAxis: number;
  readonly throttleAxis: number;
  readonly level?: boolean;
}

export interface GamepadState extends GamepadFlightAxes {
  readonly index: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly autopilot: boolean;
  readonly flaps: boolean;
  readonly gear: boolean;
  readonly views: boolean;
  readonly aircraftAction: boolean;
  readonly cannon: boolean;
  readonly level: boolean;
  readonly dpadLeft: boolean;
  readonly dpadRight: boolean;
  readonly dpadYaw: boolean;
}

const STICK_DEADZONE = 0.12;
const TRIGGER_DEADZONE = 0.04;
const BUTTON_PRESS = 0.5;

function stick(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  const magnitude = Math.abs(value);
  if (magnitude <= STICK_DEADZONE) return 0;
  return clamp(Math.sign(value) * ((magnitude - STICK_DEADZONE) / (1 - STICK_DEADZONE)), -1, 1);
}

function trigger(button: GamepadButton | undefined): number {
  const value = button?.value ?? 0;
  if (!Number.isFinite(value) || value <= TRIGGER_DEADZONE) return 0;
  return clamp((value - TRIGGER_DEADZONE) / (1 - TRIGGER_DEADZONE), 0, 1);
}

function availableGamepads(): readonly (Gamepad | null)[] {
  try {
    return globalThis.navigator?.getGamepads?.() ?? [];
  } catch {
    // An embedding page may block gamepads through Permissions Policy.
    return [];
  }
}

function standardPad(pads: readonly (Gamepad | null)[]) {
  return pads.find((device) => device?.connected && device.mapping === 'standard');
}

export function hasStandardGamepad() {
  return !!standardPad(availableGamepads());
}

function pressed(button: GamepadButton | undefined) {
  return !!button && (button.pressed || button.value >= BUTTON_PRESS);
}

export function readGamepadState(
  pads: readonly (Gamepad | null)[] = availableGamepads(),
  options?: { dpadYaw?: boolean },
): GamepadState | null {
  const device = standardPad(pads);
  if (!device) return null;
  const { axes, buttons } = device;
  const dpadYawEnabled = options?.dpadYaw ?? true;
  const dpadLeft = pressed(buttons[pad.dpadLeft.button]);
  const dpadRight = pressed(buttons[pad.dpadRight.button]);
  const left = pressed(buttons[pad.yawLeft.button]) || (dpadYawEnabled && dpadLeft);
  const right = pressed(buttons[pad.yawRight.button]) || (dpadYawEnabled && dpadRight);

  return {
    index: device.index,
    rollAxis: stick(axes[pad.flight.x]),
    // Pulling back on the stick gives positive y and raises the nose.
    pitchAxis: stick(axes[pad.flight.y]),
    rudderAxis: (right ? 1 : 0) - (left ? 1 : 0),
    throttleAxis: trigger(buttons[pad.increase.button]) - trigger(buttons[pad.decrease.button]),
    lookX: stick(axes[pad.look.x]),
    lookY: stick(axes[pad.look.y]),
    autopilot: pressed(buttons[pad.autopilot.button]),
    flaps: pressed(buttons[pad.flaps.button]),
    gear: pressed(buttons[pad.gear.button]),
    views: pressed(buttons[pad.views.button]),
    dpadLeft,
    dpadRight,
    dpadYaw: dpadLeft || dpadRight,
    level: !dpadYawEnabled && dpadLeft,
    aircraftAction: pressed(buttons[pad.aircraftAction.button]),
    cannon: pressed(buttons[pad.cannon.button]),
  };
}
