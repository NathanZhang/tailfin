import { MathUtils, Vector3 } from 'three/webgpu';
import { spring } from '@/plugins/sdk/spring';
import { joint } from '@/plugins/sdk/model';
import type { Model, VehiclePose } from '@/plugins/sdk';

const { clamp, smoothstep } = MathUtils;
const { sin, cos } = Math;

function wing(model: Model, sign: number) {
  const side = sign > 0 ? 'R' : 'L';
  const arm = joint(model, 'Humerus' + side),
    radius = joint(model, 'Radius' + side);
  const wrist = joint(model, 'Carpus' + side),
    spur = joint(model, 'Spur' + side);
  const leg = joint(model, 'Haunch' + side),
    foot = joint(model, 'Hock' + side);
  const knee = joint(model, 'Tibia' + side),
    toes = joint(model, 'Claws' + side);
  const socket = arm.position.clone();
  const digits = [1, 2, 3, 4].map((i) => ({
    a: joint(model, 'Digit' + i + 'A' + side),
    b: joint(model, 'Digit' + i + 'B' + side),
    c: joint(model, 'Digit' + i + 'C' + side),
  }));
  return (frame: VehiclePose, phase: number, power: number, dive: number, loading: number) => {
    const { elapsed, roll, bankRightRad: bank, speedMps, gLoad = 1 } = frame;
    const t = phase + 0.042 * sign * sin(elapsed * 1.87);
    const carry = power * (1 - sign * clamp(roll * 0.146, -0.123, 0.123));
    const recovery = Math.max(0, -sin(t - 0.31)) ** 2;
    const gather = carry * recovery * (1 - 0.44 * loading) * (1 - dive);
    const sweep = gather + 0.94 * dive;
    const lift = cos(t) + 0.086 * sin(t * 2 + 0.3);
    const rollTrim = sign * (bank * 0.038 + roll * 0.113);
    const shoulder =
      0.164 +
      carry * (0.648 * lift + 0.051) +
      0.015 * sin(elapsed * 3.31) -
      rollTrim +
      0.14 * loading -
      0.026 * dive;
    arm.position.y = socket.y + 0.093 * carry * cos(t + 0.45) + 0.104 * loading - 0.073 * dive;
    arm.position.z = socket.z + 0.112 * carry * cos(t + 0.32);
    const flexion = 0.027 * clamp(gLoad - 1, -0.4, 1.4) + 0.105 * loading;
    arm.rotation.set(
      -0.044 + 0.075 * carry * sin(t) + 0.108 * loading - 0.049 * dive,
      -sign * shoulder,
      sign * (0.097 * carry * sin(t - 0.37) - 0.066 * gather - 0.442 * dive),
      'ZYX',
    );
    radius.rotation.set(
      0.061 * carry * sin(t - 0.651),
      -sign * (0.322 * carry * sin(t - 0.301) - 0.096 - 0.223 * sweep),
      sign * (-0.313 * gather + 0.366 * dive + 0.104 * carry * cos(t) + 0.062 * loading),
      'ZYX',
    );
    wrist.rotation.set(
      0.124 * carry * cos(t - 0.23) - 0.092 * rollTrim,
      -sign * (0.389 * carry * sin(t - 0.92) - 0.186 * sweep - 0.102 + flexion),
      sign * (0.071 - 0.342 * gather - 1.025 * dive + 0.045 * loading),
      'ZYX',
    );
    spur.rotation.set(
      0.081 * carry * sin(t - 0.28),
      sign * 0.082 * carry * sin(t - 0.81),
      sign * (0.09 * gather + 0.145 * dive),
    );
    for (let i = 0; i < digits.length; i++) {
      const { a, b, c } = digits[i]!;
      const phi = t - 0.918 - i * 0.153;
      const fan = 1 - i * 0.209;
      const flex = carry * sin(phi);
      const feather = sin(2.84 * elapsed - 0.861 * i + sign * 0.193) * 0.031;
      a.rotation.set(
        0.079 * flex,
        -sign * fan * (0.092 * flex + feather),
        sign * i * (0.154 * gather + 0.224 * dive),
      );
      b.rotation.set(
        -0.081 * carry * sin(phi - 0.57),
        -sign * fan * (0.247 * carry * sin(phi - 0.57) - 0.11),
        sign * (-0.092 * sweep + 0.034 * i * carry),
      );
      c.rotation.set(
        0.073 * carry * cos(phi - 0.73),
        -sign * (0.145 * carry * sin(phi - 0.91) - 0.059 + feather),
        sign * (-0.081 * sweep),
      );
    }
    const tuck = 0.79 * smoothstep(speedMps, 34, 218) + 0.21 * dive;
    leg.rotation.set(0.094 * tuck + 0.03 * carry * sin(t), 0.036 * bank, -sign * tuck * 0.051);
    knee.rotation.x = -0.208 * tuck - 0.023 * carry * sin(t - 0.31);
    foot.rotation.x = 0.078 * sin(t - 0.83) * carry - 0.256 * tuck;
    toes.rotation.x = 0.236 * tuck + 0.087 * sin(t - 1.29) * carry - 0.081;
  };
}

function tailWave(count: number) {
  const bend = new Float64Array(count);
  let drive = 0;
  return (demand: number, dt: number, snap: boolean) => {
    if (snap) {
      drive = demand;
      return bend.fill(demand);
    }
    if (dt <= 0) return bend;
    const steps = Math.ceil(dt * 120);
    const h = (7.8 * dt) / steps;
    const amount = -Math.expm1(-h);
    const previousWeight = amount / h - (1 - amount);
    for (let i = 1; i <= steps; i++) {
      let start = drive + (demand - drive) * ((i - 1) / steps);
      let end = drive + (demand - drive) * (i / steps);
      for (let j = 0; j < count; j++) {
        const current = bend[j]!;
        const next = current + amount * (end - current) - previousWeight * (end - start);
        bend[j] = next;
        start = current;
        end = next;
      }
    }
    drive = demand;
    return bend;
  };
}

function bindEye(model: Model, side: 'L' | 'R') {
  const iris = joint(model, 'Eye' + side);
  const upper = joint(model, 'Brow' + side);
  const lower = joint(model, 'Lid' + side);
  const axis = new Vector3(0.54, side === 'L' ? 0.88 : -0.88, 0).normalize();
  return (look: number, close: number) => {
    iris.rotation.z = look;
    upper.quaternion.setFromAxisAngle(axis, -0.777 * close);
    lower.quaternion.setFromAxisAngle(axis, 0.638 * close);
  };
}

export function bindWyvern(model: Model) {
  const tail = Array.from({ length: 14 }, (_, i) => joint(model, 'Tail' + i));
  const neck = Array.from({ length: 5 }, (_, i) => joint(model, 'Neck' + i));
  const skull = joint(model, 'Skull'),
    jaw = joint(model, 'Mandible');
  const eyes = [bindEye(model, 'L'), bindEye(model, 'R')];
  const wings = [wing(model, -1), wing(model, 1)];
  const propagate = tailWave(tail.length);
  const trail = tailWave(tail.length);
  const lead = spring(18),
    cup = spring(9.2);
  const gaze = spring(9),
    fold = spring(8.2);
  let previous: number | undefined;
  const forward = joint(model, 'Seat').position.y;
  const motion = { heaveG: 0, pitchRad: 0, bankRightRad: 0, brace: 0 };
  function pose(frame: VehiclePose, inhale: number, open: number) {
    const { dt, elapsed, bankRightRad: bank, roll, pitchRad, pitchRateRadS = 0, yaw } = frame;
    const snap =
      previous === undefined || elapsed < previous || elapsed - previous > 0.35 || dt > 0.35;
    previous = elapsed;
    const rotation = clamp(pitchRateRadS / 0.78, -1, 1);
    const intent = lead(rotation, dt, snap);
    const loading = cup(Math.max(0, rotation), dt, snap);
    const dive = fold(clamp(-pitchRad * 1.61 - rotation * 0.84, 0, 1), dt, snap);
    const {
      phaseRad: phase,
      intensity: power,
      angularSpeedRadS: omega = 3.2,
    } = frame.cycle ?? {
      phaseRad: 0,
      intensity: 0,
    };
    const pulse = sin(phase - 0.96) * power;
    const body = model.scene;
    const heave = 0.428 * pulse;
    const glide = 0.056 * sin(elapsed * 1.79);
    const pitchLift = 0.029 * power * cos(phase - 0.741);
    motion.pitchRad = pitchLift + 0.016 * inhale - 0.035 * open + 0.036 * intent;
    motion.bankRightRad = roll * 0.026 - 0.017 * power * sin(phase * 2.0 - 0.53);
    motion.heaveG = -((heave + forward * pitchLift) * omega ** 2 + glide * 1.79 ** 2) / 9.80665;
    motion.brace = Math.min(1, inhale + 0.61 * open);
    body.position.y = heave + glide;
    body.rotation.set(motion.pitchRad, 0, -motion.bankRightRad);
    const t = frame.greeting?.progress ?? 0;
    const attention = (frame.greeting?.bearingRad ?? 0) * (1 - open) * (1 - inhale);
    const glance = (delay: number) =>
      -attention *
      smoothstep(t, delay, 0.274 + delay) *
      (1 - smoothstep(t, 0.63 + delay, 0.902 + delay));
    const aim = gaze(clamp(-bank * 0.289 - yaw * 0.254, -0.433, 0.433), dt, snap);
    for (const flap of wings) flap(frame, phase, power, dive, loading);
    const drive = clamp(bank * 0.083 + yaw * 0.071 + roll * 0.043, -0.175, 0.175);
    const bend = propagate(drive, dt, snap);
    const lag = trail(pitchRad, dt, snap);
    for (let i = 0; i < tail.length; i++) {
      const turn = bend[i]!;
      const sway = sin(elapsed * 2.47 - i * 0.607);
      tail[i]!.rotation.set(
        -0.006 +
          0.019 * power * sin(phase - i * 0.481) +
          (lag[i]! - pitchRad) * 0.06 +
          0.012 * sin(elapsed * 1.51 - i * 0.673),
        -0.012 * bank + 0.009 * sway,
        turn + 0.031 * sway - 0.011 * sin(elapsed * 0.87 - i * 0.231),
      );
    }
    for (let i = 0; i < neck.length; i++) {
      const flex = Math.cos(i * 0.683);
      neck[i]!.rotation.set(
        -0.017 * pulse +
          0.009 * sin(elapsed * 1.96 - i * 0.64) -
          pitchRad * 0.032 +
          intent * (0.018 + 0.004 * i) +
          0.045 * flex * inhale -
          open * 0.017 +
          0.032 * Math.abs(glance(0.034)),
        -bank * 0.041,
        aim * 0.143 +
          (0.061 + i * 0.038) * glance(0.077 - 0.014 * i) +
          sin(elapsed * 1.31 - i * 0.227) * 0.0072,
      );
    }
    skull.rotation.set(
      0.048 -
        0.015 * pulse +
        0.026 * sin(elapsed * 1.28) -
        pitchRad * 0.107 +
        0.054 * intent +
        0.083 * inhale -
        0.061 * open,
      -bank * 0.118,
      aim * 0.38 + 0.389 * glance(0),
    );
    jaw.rotation.x = -(0.026 + 0.014 * sin(elapsed * 2.038) + 0.13 * inhale + 0.483 * open);
    const cycle = elapsed % 11.41;
    const blink = cycle - (cycle < 6 ? 4.05 : 8.47);
    const close = smoothstep(blink, 0, 0.085) * (1 - smoothstep(blink, 0.118, 0.301));
    const look =
      0.177 * glance(0) +
      aim * 0.516 +
      0.042 * sin(elapsed * 2.03) +
      0.054 * Math.tanh(8 * sin(elapsed * 1.57));
    for (const eye of eyes)
      eye(look, Math.max(close * (1 - open), 0.29 * inhale + 0.127 * open, 0.135 * dive));
  }
  return { pose, motion };
}
