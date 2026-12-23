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
  autopilot: false,
  flaps: false,
  gear: false,
  views: false,
  aircraftAction: false,
  dpadYaw: false,
};

const modifiers = new Set<string>(keys.shift);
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
]);

function held(down: ReadonlySet<string>, codes: readonly string[]) {
  for (const code of codes) if (down.has(code)) return 1;
  return 0;
}

export function readManualFlightAxes(
  keysDown: ReadonlySet<string>,
  gamepad?: GamepadFlightAxes | null,
): MotionControls {
  const pitch = held(keysDown, keys.up) - held(keysDown, keys.down);
  const rapidPitch =
    pitch !== 0 &&
    held(keysDown, keys.shift) &&
    (keysDown.has(keys.up[0]) || keysDown.has(keys.down[0]));
  return {
    ...(rapidPitch && { rapidPitch: true }),
    level: keysDown.has(keys.level),
    rollAxis: clamp(
      held(keysDown, keys.right) - held(keysDown, keys.left) + (gamepad?.rollAxis ?? 0),
      -1,
      1,
    ),
    pitchAxis: clamp(pitch + (gamepad?.pitchAxis ?? 0), -1, 1),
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
  getCameraMode: () => CameraMode | 'action';
  onSelectCameraMode: (mode: CameraMode) => void;
  onToggleAutopilot: () => void;
  onCycleFlaps: () => void;
  onToggleGear?: () => void;
  onAircraftAction?: () => void;
  onWave?: () => void;
  hasRetractableGear?: () => boolean;
  onCycleCameraMode?: () => void;
  onPointerDrag: (dx: number, dy: number) => void;
  onPointerPan?: (dx: number, dy: number) => void;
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
  let blurred = false;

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

  const sampleGamepad = (): GamepadState => {
    if (!acceptsInput()) return NO_GAMEPAD_STATE;
    const state = readGamepadState();
    const last = previous;
    previous = state;
    if (
      !state ||
      blurred ||
      isPaused() ||
      isEditingOrInDialog(globalThis.document?.activeElement ?? null)
    )
      return NO_GAMEPAD_STATE;
    if (!last || state.index !== last.index) return state;
    if (state.autopilot && !last.autopilot) onToggleAutopilot();
    if (state.flaps && !last.flaps) onCycleFlaps();
    if (state.gear && !last.gear) gearOrFlaps();
    if (state.aircraftAction && !last.aircraftAction && !state.dpadYaw) params.onAircraftAction?.();
    if (state.views && !last.views) onCycleCameraMode?.();
    return state;
  };
  let activePointerId: number | null = null;
  let panning = false;
  const canPan = () => !!params.onPointerPan && getCameraMode() === 'chase';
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
    if (isPaused()) return;
    if (modifiers.has(code)) {
      keysDown.add(code);
      if (keysDown.has(keys.up[0]) || keysDown.has(keys.down[0])) pending.add(code);
    } else if (continuous.has(code)) {
      pending.add(code);
      keysDown.add(code);
      if (code === keys.up[0] || code === keys.down[0]) {
        if (event.shiftKey && !held(keysDown, keys.shift)) keysDown.add(keys.shift[0]);
        for (const shift of keys.shift) if (keysDown.has(shift)) pending.add(shift);
      }
    } else if (code === keys.autopilot) onToggleAutopilot();
    else if (code === keys.aircraftAction) params.onAircraftAction?.();
    else if (code === keys.wave) params.onWave?.();
    else if (code === keys.gear) gearOrFlaps();
    else if (code === keys.flaps) onCycleFlaps();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    keysDown.delete(event.code);
    if (event.shiftKey === false) for (const shift of keys.shift) keysDown.delete(shift);
  };

  const endDrag = (): void => {
    const id = activePointerId;
    if (id === null) return;
    activePointerId = null;
    try {
      domElement.releasePointerCapture(id);
    } catch {}
  };

  const clear = (): void => {
    keysDown.clear();
    pending.clear();
    previous = null;
    endDrag();
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!acceptsInput() || activePointerId !== null) return;
    panning = event.button === 2 && canPan();
    if (event.button !== 0 && !panning) return;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    try {
      domElement.setPointerCapture(event.pointerId);
    } catch {}
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!acceptsInput() || activePointerId !== event.pointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (panning) {
      if (!canPan()) return endDrag();
      const height = Math.max(1, domElement.clientHeight);
      params.onPointerPan?.(dx / height, dy / height);
    } else onPointerDrag(dx, dy);
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId === activePointerId) endDrag();
  };

  const onMenu = (event: MouseEvent) => {
    if (acceptsInput() && canPan() && event.button === 2) event.preventDefault();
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
  domElement.addEventListener('contextmenu', onMenu);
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
      domElement.removeEventListener('contextmenu', onMenu);
      domElement.removeEventListener('wheel', onWheel);
    },
  };
}
