import { MathUtils, Matrix4, Vector3 } from 'three/webgpu';
import { joint } from '@/plugins/sdk/model';
import { spring } from '@/plugins/sdk/spring';
import type { Model, SeatMotion, VehiclePose } from '@/plugins/sdk';
import { leatherStrap } from './strap';

const loop = 6;
const guide = loop + 44;
const fist = guide + 34;
const heel = fist - 6;
const thumb = fist + 4;
const middle = thumb + 28;
const leatherLengthM = 16.68;
const rows = middle * 2 + 1;
const bight = new Vector3(0, 1, 0);

function span(row: (i: number) => Vector3, start: number, end: number) {
  const a = row(start),
    b = row(end);
  const chord = new Vector3(),
    bow = new Vector3();
  return (slack: number, out: number, down: number) => {
    const length = chord.subVectors(b, a).length();
    const height = Math.sqrt(0.375 * slack * (length + 0.9 * slack));
    bow.set(out, 0, -down);
    bow.addScaledVector(chord, -bow.dot(chord) / (length * length)).setLength(height);
    for (let i = start + 1; i < end; i++) {
      const t = (i - start) / (end - start);
      row(i)
        .lerpVectors(a, b, t)
        .addScaledVector(bow, 4 * t * (1 - t));
    }
  };
}

function cubic(node: Vector3, a: Vector3, p: Vector3, q: Vector3, b: Vector3, t: number) {
  const u = 1 - t;
  return node
    .copy(a)
    .multiplyScalar(u * u * u)
    .addScaledVector(p, 3 * u * u * t)
    .addScaledVector(q, 3 * u * t * t)
    .addScaledVector(b, t * t * t);
}

export function bridle(model: Model, motion: SeatMotion) {
  const saddle = joint(model, 'Seat');
  const strap = leatherStrap(rows, model.byName.get('Tack'));
  saddle.add(strap.mesh);
  const center = strap.path[middle]!;
  const pressure = spring(12),
    float = spring(15),
    rein = spring(11),
    wind = spring(7);
  let last: number | undefined;

  function half(sign: number) {
    const suffix = sign > 0 ? 'R' : 'L';
    const grip = joint(model, 'Grip' + suffix);
    const ring = joint(model, 'ReinRing' + suffix);
    const fairlead = joint(model, 'ReinGuide' + suffix);
    const base = grip.position.clone();
    const index = (i: number) => (sign > 0 ? rows - 1 - i : i);
    const row = (i: number) => strap.path[index(i)]!;
    const edge = (i: number) => strap.rails[index(i)]!;
    const start = row(loop),
      eye = row(guide),
      palm = row(fist),
      top = row(thumb);
    const farSpan = span(row, loop, guide),
      nearSpan = span(row, guide, heel);
    const entry = row(heel);
    const up = new Vector3(),
      ahead = new Vector3(),
      p = new Vector3(),
      q = new Vector3();
    const local = new Matrix4();
    const ringAxis = new Vector3(),
      gripAxis = new Vector3();
    const x = sign * Math.sin(1.162),
      z = Math.cos(1.162);
    const wrap = Array.from({ length: loop + 1 }, (_, i) => {
      const angle = Math.PI * (1 - i / loop);
      const radial = 0.0185 * Math.cos(angle);
      return new Vector3(-sign * z * radial, -0.087 + 0.0185 * Math.sin(angle), sign * x * radial);
    });

    function lay(steer: number, settle: number, brace: number, draw: number, slack = 0) {
      const pull = sign * steer;
      grip.position.set(
        base.x + sign * (0.016 * pull + 0.011 * brace) - slack * 0.119,
        base.y - 0.046 * pull + 0.04 * brace - 0.015 * settle - 0.052 * draw,
        base.z + 0.029 * pull - 0.026 * brace + 0.032 * settle + 0.036 * draw - 0.196 * slack,
      );
      grip.rotation.set(
        1.429 + 0.092 * pull - 0.105 * draw,
        -sign * (0.23 + pull * 0.053),
        sign * (0.208 - 0.085 * pull),
        'ZYX',
      );
      up.set(0, 1, 0).applyQuaternion(grip.quaternion);
      ahead.set(0, 0, -1).applyQuaternion(grip.quaternion);
      saddle.worldToLocal(fairlead.getWorldPosition(eye));
      ring.updateWorldMatrix(true, false);
      local.copy(saddle.matrixWorld).invert().multiply(ring.matrixWorld);
      ringAxis.set(x, 0, z).transformDirection(local);
      gripAxis.set(sign * 0.54, 0, -0.842).applyQuaternion(grip.quaternion);
      for (let i = 0; i <= loop; i++) row(i).copy(wrap[i]!).applyMatrix4(local);
      for (let i = 0; i <= thumb; i++) {
        const ease = MathUtils.smoothstep(i, loop, fist - 8);
        edge(i).lerpVectors(ringAxis, gripAxis, ease);
      }
      palm.copy(grip.position);
      entry.copy(palm).addScaledVector(up, -0.078).addScaledVector(ahead, 0.064);
      return start.distanceTo(eye) + eye.distanceTo(entry);
    }
    function bridge() {
      for (let i = fist + 1; i <= thumb; i++)
        row(i)
          .copy(palm)
          .addScaledVector(up, (i - fist) * 0.013);
      p.copy(top).addScaledVector(up, 0.072).addScaledVector(ahead, 0.015);
      q.copy(center);
      q.x += sign * 0.117;
      for (let i = thumb + 1; i <= middle; i++) {
        const t = (i - thumb) / (middle - thumb);
        edge(i).lerpVectors(gripAxis, bight, MathUtils.smoothstep(t, 0, 1));
        if (i < middle) cubic(row(i), top, p, q, center, t);
      }
      let length = 0;
      for (let i = fist; i < middle; i++) length += row(i).distanceTo(row(i + 1));
      return length;
    }
    function bow(slack: number, flow: number) {
      farSpan(slack * 0.69, sign, 0.47);
      nearSpan(slack * 0.31, sign * 0.61 - flow * 0.15, 1);
      p.subVectors(entry, row(heel - 1))
        .setLength(0.047)
        .add(entry);
      q.copy(palm).addScaledVector(up, -0.061);
      for (let i = heel + 1; i < fist; i++)
        cubic(row(i), entry, p, q, palm, (i - heel) / (fist - heel));
    }
    return { grip, lay, bridge, bow };
  }
  const left = half(-1),
    right = half(1);
  function update(frame?: VehiclePose) {
    const t = frame?.elapsed ?? 0,
      dt = frame?.dt ?? 0;
    const snap = last === undefined || t < last || t - last > 0.35 || dt > 0.35;
    if (frame) last = t;
    const bank = frame?.bankRightRad ?? 0;
    const intent = MathUtils.clamp(
      bank * 0.64 + (frame?.roll ?? 0) * 0.62 + (frame?.yaw ?? 0) * 0.55,
      -1,
      1,
    );
    const steer = pressure(intent, dt, snap);
    const settle = float(MathUtils.clamp(-motion.heaveG + 1.55 * motion.pitchRad, -1, 1), dt, snap);
    const flow = wind(bank, dt, snap);
    const brace = motion.brace ?? 0;
    const draw = rein(
      MathUtils.clamp((frame?.pitchRateRadS ?? 0) * 1.24 + (frame?.pitchRad ?? 0) * 0.53, -1, 1),
      dt,
      snap,
    );
    const wave = frame?.greeting?.progress ?? 0;
    const release =
      MathUtils.smoothstep(wave, 0.117, 0.33) * (1 - MathUtils.smoothstep(wave, 0.71, 0.905));
    const spans =
      left.lay(steer, settle, brace, draw) + right.lay(steer, settle, brace, draw, release);
    const available = leatherLengthM - spans - 2 * (0.058 + 0.111);
    const droop = MathUtils.clamp((available - 1.02) * 0.33, -0.088, 0.104);
    center.set(
      -flow * 0.031,
      0.634 + 0.034 * brace - 0.026 * settle + droop * 0.67,
      0.154 + 0.039 * settle - 0.028 * brace + 0.019 * steer * steer - droop,
    );
    const excess = available - left.bridge() - right.bridge();
    const slack = 0.5 * (excess + Math.hypot(excess, 0.014));
    left.bow(slack * (0.5 + 0.39 * steer), flow);
    right.bow(slack * (0.5 - 0.39 * steer), flow);
    strap.update();
  }
  function setOccupied(occupied: boolean) {
    strap.mesh.material.visible = occupied;
  }
  setOccupied(false);
  update();
  return { leftGrip: left.grip, rightGrip: right.grip, setOccupied, update };
}
