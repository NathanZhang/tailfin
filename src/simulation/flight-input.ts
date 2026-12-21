import { acceptsShortcut, isEditingOrInDialog } from '@/platform/keyboard';
import { CAMERA_MODE_BY_SHOT } from '@/config/constants';
import { FLIGHT_KEYS as keys } from '@/config/flight-controls';
import type { CameraMode } from '@/contracts';
import { clamp } from './flight-atmosphere';
import { type GamepadFlightAxes, type GamepadState, readGamepadState } from './gamepad-input';
import type { MotionControls } from './flight-model';

const NO_GAMEPAD_STATE: GamepadState = {
  index: -1,
  rollAxis: 0,
  pitchAxis: 0,
  rudderAxis: 0,
  throttleAxis: 0,
  lookX: 0,
  lookY: 0,
  dpadUp: false,
  flaps: false,
  gear: false,
  views: false,
  aircraftAction: false,
  fire: false,
  level: false,
  dpadLeft: false,
  dpadRight: false,
  dpadYaw: false,
};

const continuous = new Set<string>([
  ...keys.left,
  ...keys.right,
  ...keys.up,
  ...keys.down,
  keys.yawLeft,
  keys.yawRight,
  keys.increase,
  keys.decrease,
  keys.level,
  keys.fire,
]);

function held(down: ReadonlySet<string>, codes: readonly string[]) {
  for (const code of codes) if (down.has(code)) return 1;
  return 0;
}

export function readManualFlightAxes(
  keysDown: ReadonlySet<string>,
  gamepad?: GamepadFlightAxes | null,
): MotionControls {
  return {
    level: keysDown.has(keys.level) || Boolean(gamepad?.level),
    rollAxis: clamp(
      held(keysDown, keys.right) - held(keysDown, keys.left) + (gamepad?.rollAxis ?? 0),
      -1,
      1,
    ),
    pitchAxis: clamp(
      held(keysDown, keys.down) - held(keysDown, keys.up) + (gamepad?.pitchAxis ?? 0),
      -1,
      1,
    ),
    throttleAxis: clamp(
      Number(keysDown.has(keys.increase)) -
        Number(keysDown.has(keys.decrease)) +
        (gamepad?.throttleAxis ?? 0),
      -1,
      1,
    ),
    rudderAxis: clamp(
      Number(keysDown.has(keys.yawRight)) -
        Number(keysDown.has(keys.yawLeft)) +
        (gamepad?.rudderAxis ?? 0),
      -1,
      1,
    ),
  };
}

export interface FlightInputBindings {
  sampleKeys(dt: number): ReadonlySet<string>;
  sampleGamepad(): GamepadState;
  clear(): void;
  dispose(): void;
}

export function bindFlightInputListeners(params: {
  domElement: HTMLElement;
  isPaused: () => boolean;
  isDisposed: () => boolean;
  isControlled?: () => boolean;
  getCameraMode: () => CameraMode;
  onSelectCameraMode: (mode: CameraMode) => void;
  onToggleAutopilot: () => void;
  onCycleFlaps: () => void;
  onToggleGear?: () => void;
  onAircraftAction?: () => void;
  onCycleWeapon?: () => void;
  onCancelRelease?: () => void;
  onReloadWeapon?: () => void;
  hasWeapons?: () => boolean;
  hasRetractableGear?: () => boolean;
  onCycleCameraMode?: () => void;
  onPointerDrag: (dx: number, dy: number) => void;
  onWheelZoom: (deltaY: number) => void;
}): FlightInputBindings {
  const {
    domElement,
    isPaused,
    isDisposed,
    getCameraMode,
    onSelectCameraMode,
    onToggleAutopilot,
    onCycleFlaps,
    onToggleGear,
    onCycleCameraMode,
    onPointerDrag,
    onWheelZoom,
  } = params;

  const acceptsInput = () => {
    if (!isDisposed() && (params.isControlled?.() ?? true)) return true;
    clear();
    return false;
  };
  const keysDown = new Set<string>();
  const pending = new Set<string>();
  let previous: GamepadState | null = null;
  let padFiring = false;
  let padLeveling = false;
  let blurred = false;

  // A press and release can both arrive between two rendered frames.
  const sampleKeys = (dt: number): ReadonlySet<string> => {
    if (!acceptsInput()) return keysDown;
    if (isPaused()) {
      keysDown.clear();
      pending.clear();
    }
    if (!pending.size || dt <= 0) return keysDown;
    const sampled = new Set([...keysDown, ...pending]);
    pending.clear();
    return sampled;
  };

  const gearOrFlaps = () => {
    if (onToggleGear && params.hasRetractableGear?.()) onToggleGear();
    else onCycleFlaps();
  };

  // The new weapon needs its own press, even when swapping mid-burst.
  function cycleWeapon() {
    keysDown.delete(keys.fire);
    pending.delete(keys.fire);
    padFiring = false;
    params.onCycleWeapon?.();
  }

  const sampleGamepad = (): GamepadState => {
    if (!acceptsInput()) return NO_GAMEPAD_STATE;
    const f35bDpad = params.hasWeapons?.() ?? false;
    const state = readGamepadState(undefined, { dpadYaw: !f35bDpad });
    const last = previous;
    previous = state;
    if (last && last.index !== state?.index) params.onCancelRelease?.();
    if (
      !state ||
      blurred ||
      isPaused() ||
      isEditingOrInDialog(globalThis.document?.activeElement ?? null)
    ) {
      padFiring = false;
      padLeveling = false;
      return NO_GAMEPAD_STATE;
    }
    // A button may have woken or connected the controller.
    if (!last || state.index !== last.index) {
      padFiring = false;
      padLeveling = false;
      return { ...state, fire: false, level: false };
    }
    const dpadVertical = state.dpadUp || state.aircraftAction;
    // Require a fresh press after wake, pause or diagonal D-pad input.
    padFiring = state.fire && (padFiring || !last.fire);
    padLeveling = f35bDpad && state.dpadLeft && (padLeveling || (!last.dpadLeft && !dpadVertical));
    // Count only straight D-pad presses. Releasing the perpendicular axis on a diagonal is not a new press.
    if (state.dpadUp && !last.dpadUp && !state.dpadYaw && !state.aircraftAction) {
      if (f35bDpad) cycleWeapon();
      else onToggleAutopilot();
    }
    if (state.flaps && !last.flaps) onCycleFlaps();
    if (state.gear && !last.gear) gearOrFlaps();
    if (state.aircraftAction && !last.aircraftAction && !state.dpadYaw) params.onAircraftAction?.();
    if (f35bDpad && state.dpadRight && !last.dpadRight && !dpadVertical) params.onReloadWeapon?.();
    if (state.views && !last.views) onCycleCameraMode?.();
    return state.fire === padFiring && state.level === padLeveling
      ? state
      : { ...state, fire: padFiring, level: padLeveling };
  };
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!acceptsInput() || !acceptsShortcut(event)) return;
    const code = event.code;

    if (continuous.has(code) && code.startsWith('Arrow')) event.preventDefault();
    if (event.repeat) return;
    if (code.startsWith('Digit')) {
      const mode = CAMERA_MODE_BY_SHOT[Number(code.slice(5))];
      if (mode) onSelectCameraMode(mode);
      return;
    }
    if (code === keys.reloadWeapon) {
      params.onReloadWeapon?.();
      return;
    }
    if (isPaused()) return;
    if (continuous.has(code)) {
      pending.add(code);
      keysDown.add(code);
    } else if (code === keys.cycleWeapon && params.hasWeapons?.()) cycleWeapon();
    else if (code === keys.autopilot) onToggleAutopilot();
    else if (code === keys.aircraftAction) params.onAircraftAction?.();
    else if (code === keys.gear) gearOrFlaps();
    else if (code === keys.flaps) onCycleFlaps();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    keysDown.delete(event.code);
  };

  const endDrag = (): void => {
    const id = activePointerId;
    if (id === null) return;
    activePointerId = null;
    try {
      domElement.releasePointerCapture(id);
    } catch {
      // Focus loss and synthetic input can end capture ahead of the browser event.
    }
  };

  const clear = (): void => {
    keysDown.clear();
    pending.clear();
    previous = null;
    params.onCancelRelease?.();
    padFiring = false;
    padLeveling = false;
    endDrag();
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!acceptsInput() || event.button !== 0 || activePointerId !== null) return;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    try {
      domElement.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!acceptsInput() || activePointerId !== event.pointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    onPointerDrag(dx, dy);
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId === activePointerId) endDrag();
  };

  const onWheel = (event: WheelEvent): void => {
    if (!acceptsInput() || getCameraMode() === 'cockpit') return;
    event.preventDefault();
    onWheelZoom(event.deltaY);
  };

  const onWindowBlur = () => {
    blurred = true;
    clear();
  };
  const onWindowFocus = () => {
    blurred = false;
  };
  const onFocus = (event: FocusEvent) => {
    if (isEditingOrInDialog(event.target)) clear();
  };
  window.addEventListener('focus', onWindowFocus);
  window.addEventListener('focusin', onFocus);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);
  domElement.addEventListener('lostpointercapture', onPointerUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  return {
    sampleKeys,
    sampleGamepad,
    clear,
    dispose: () => {
      clear();
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('pointermove', onPointerMove);
      domElement.removeEventListener('pointerup', onPointerUp);
      domElement.removeEventListener('pointercancel', onPointerUp);
      domElement.removeEventListener('lostpointercapture', onPointerUp);
      domElement.removeEventListener('wheel', onWheel);
    },
  };
}
