import { waveTarget } from './wave';
import { spring } from './spring';
import { MathUtils, Object3D } from 'three/webgpu';
import { biped, type Grasp } from './articulation';
import { prepareSkin } from './model';
import type { Rider, RiderContext, VehiclePose } from './index';

const { clamp, smoothstep } = MathUtils;

function scanHorizon(time: number) {
  const t = time % 13.8;
  function glance(at: number, hold: number) {
    return smoothstep(t, at, at + 0.37) * (1 - smoothstep(t, at + hold, at + hold + 0.61));
  }
  return 0.147 * glance(1.62, 1.21) - 0.186 * glance(5.08, 1.61) + 0.087 * glance(10.76, 0.69);
}

interface Fit {
  readonly seatHeight: number;
  readonly mobility: number;
  readonly headFreedom: number;
  readonly inertia: number;
  readonly grasp: Grasp;
}

export function astride(
  { model, seat, seatType }: RiderContext,
  fit: Fit,
  equipment?: (dt: number, snap: boolean, balance: number, load: number) => void,
): Rider {
  const cockpit = seatType === 'cockpit';
  const { pelvis, spine, chest, nape, helmet, sides } = biped(model);
  const eye = new Object3D();
  eye.position.set(0, -0.022, 0.105);
  helmet.add(eye);
  const root = model.scene;
  root.name = 'SeatedRider';
  prepareSkin(root);
  const wave = waveTarget(root, seat.rightGrip, cockpit);
  const soften = spring(27 / fit.inertia),
    weight = spring(17 / fit.inertia);
  const lean = spring(11 / fit.inertia),
    turn = spring(10 / fit.inertia),
    glance = spring(19 / fit.inertia);
  const pitchResponse = spring(12 / fit.inertia);
  const horizon = spring(18 / fit.inertia),
    level = spring(21 / fit.inertia),
    brace = spring(14 / fit.inertia);
  let lastTime: number | undefined;
  let lastClimb = 0,
    lastSpeed = 0;
  const hold = () => {
    for (const side of sides) side.grasp(fit.grasp);
  };
  hold();

  function pose(f?: VehiclePose) {
    const time = f?.elapsed ?? 0,
      dt = f?.dt ?? 0;
    const snap = lastTime === undefined || time < lastTime || time - lastTime > 0.35 || dt > 0.35;
    const speed = f?.speedMps ?? 0,
      climb = f?.verticalSpeedMps ?? 0;
    const roll = f?.roll ?? 0,
      yaw = f?.yaw ?? 0,
      bank = f?.bankRightRad ?? 0,
      pitch = f?.pitchRad ?? 0;
    const motion = seat.motion;
    const hand = wave(f?.greeting);
    const ready = motion?.brace ?? 0;
    const delta = snap || dt <= 0 ? 0 : 1 / dt;
    const vertical = clamp(((climb - lastClimb) * delta) / 9.80665, -1, 1.5);
    const surge = clamp(((speed - lastSpeed) * delta) / 8, -1, 1);
    if (f && (snap || dt > 0)) {
      lastSpeed = speed;
      lastClimb = climb;
      lastTime = time;
    }
    const angle = clamp(-pitch * 1.4, 0, 1);
    const rotation = pitchResponse(Math.tanh((f?.pitchRateRadS ?? 0) * 1.75), dt, snap);
    const load = (f?.gLoad ?? 1) - 1 + (motion?.heaveG ?? 0);
    const base = clamp(load, -0.85, 1.65);
    const heave = clamp(load + vertical * 0.36, -0.85, 1.65) - base;
    const squeeze = soften(base, dt, snap, heave),
      compression = weight(squeeze, dt, snap);
    const tuck = brace(
      clamp(speed / 242, 0, 1) * 0.54 + angle * 0.39 + ready * 0.39,
      dt,
      snap,
      surge * 0.17,
    );
    const balance = lean(clamp(bank * 0.83 + roll * 0.39 + yaw * 0.2, -1, 1), dt, snap);
    const intent = clamp(0.64 * bank + 0.36 * roll + 0.47 * yaw, -1, 1);
    const shoulders = turn(intent, dt, snap);
    const gaze = glance(
      intent * 0.64 + scanHorizon(time) * (1 - Math.abs(intent)) * (1 - ready),
      dt,
      snap,
    );
    const head = fit.headFreedom;
    const follow = (1 - head) * gaze + hand.turn * (1.85 - head);
    const tilt = pitch + (motion?.pitchRad ?? 0);
    const stabilize = horizon(0.52 * Math.tanh(tilt / 0.52), dt, snap);
    const bankTilt = bank + (motion?.bankRightRad ?? 0);
    const righting = level(
      clamp(0.057 * roll - 0.32 * bankTilt - 0.06 * balance, -0.34, 0.34),
      dt,
      snap,
    );
    const breath = 0.009 * Math.sin(time * 1.73 + 0.34 * Math.sin(time * 0.87));
    const mobility = fit.mobility * (cockpit ? 0.28 : 1);
    const posture = mobility * (0.186 * tuck + 0.077 * compression + breath);
    const fold = posture + mobility * (0.108 * angle - 0.103 * rotation);
    const yoke = (1 - head) * (0.068 - stabilize * 0.095);
    pelvis.position.set(
      0.014 * balance,
      -0.034 + 0.009 * tuck,
      fit.seatHeight - 0.008 * squeeze - 0.015 * Math.max(0, rotation),
    );
    pelvis.rotation.set(
      -0.058 - (seat.forwardLeanRad ?? 0) - 0.026 * squeeze,
      0.034 * balance,
      -0.036 * shoulders,
    );
    spine.rotation.set(
      -0.155 * mobility - 0.55 * fold + yoke * 0.66,
      0.073 * balance * mobility,
      -0.059 * shoulders - 0.11 * follow,
    );
    chest.rotation.set(
      -0.103 * mobility - 0.45 * fold + yoke * 0.34,
      0.045 * balance * mobility,
      -0.098 * shoulders * mobility - 0.095 * follow,
    );
    const extension =
      (cockpit ? 0.1 : 0.271) +
      posture -
      stabilize * 0.54 +
      0.029 * (squeeze - compression) -
      0.074 * ready;
    const lift =
      head * (extension > 0.66 ? 0.66 + 0.084 * Math.tanh((extension - 0.66) / 0.084) : extension);
    const counter = head * righting;
    const aim = -head * (gaze - shoulders * 0.15 + hand.turn * 0.74);
    nape.rotation.set(lift * 0.44, counter * 0.5, aim * 0.36);
    helmet.rotation.set(lift * 0.56 + breath * head, counter * 0.5, aim * 0.64, 'ZXY');
    for (const side of sides) {
      const pull = side.sign * shoulders;
      side.clavicle.rotation.set(
        0,
        -side.sign * (0.027 + 0.037 * compression),
        side.sign * (0.089 + 0.054 * tuck + 0.076 * pull) * mobility,
      );
      side.elbow.x = side.sign * (0.395 + 0.096 * tuck - 0.055 * pull + 0.036 * compression);
      side.knee.x = side.sign * (cockpit ? 0.082 : 0.45 - 0.027 * side.sign * balance);
      if (side.sign > 0) {
        side.elbow.x += hand.lift * 0.198;
        side.grasp(fit.grasp, hand.open);
      }
      side.mount(seat, hand.target);
    }
    equipment?.(dt, snap, balance, load + heave);
  }
  return {
    root,
    canWave: true,
    ...(!seat.fixedSightline && { eye }),
    mount: () => {
      hold();
      pose();
    },
    animate: pose,
  };
}
