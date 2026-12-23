import type { Activity, ActivityStatus, WorldPoint } from './session';

export interface CourseGate {
  readonly lat: number;
  readonly lon: number;
  readonly radiusM: number;
}

export interface TimedCourse {
  readonly gates: readonly CourseGate[];
  readonly limitSeconds: number;
}

const radians = Math.PI / 180;
const radius = 6_371_000;

function onSphere({ lat, lon }: Pick<WorldPoint, 'lat' | 'lon'>) {
  const horizontal = radius * Math.cos(lat * radians);
  return {
    x: horizontal * Math.cos(lon * radians),
    y: horizontal * Math.sin(lon * radians),
    z: radius * Math.sin(lat * radians),
  };
}

type Point = ReturnType<typeof onSphere>;

function entryFraction(
  from: Point,
  to: Point,
  gate: ReturnType<typeof checkedGate>,
  earliest: number,
) {
  const x = from.x - gate.x,
    y = from.y - gate.y,
    z = from.z - gate.z;
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.z - from.z;
  const speed2 = dx * dx + dy * dy + dz * dz;
  const distance2 = x * x + y * y + z * z - gate.chord2;
  if (speed2 === 0) return distance2 <= 0 ? earliest : Infinity;
  const dot = x * dx + y * dy + z * dz;
  const discriminant = dot * dot - speed2 * distance2;
  if (discriminant < 0) return Infinity;
  const root = Math.sqrt(discriminant);
  if ((-dot + root) / speed2 < earliest) return Infinity;
  return Math.max(earliest, (-dot - root) / speed2);
}

function checkedGate(gate: CourseGate) {
  if (!gate) throw new RangeError('Invalid geographic gate');
  const { lat, lon, radiusM } = gate;
  if (
    !(Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && radiusM > 0 && radiusM <= 25_000) ||
    ![lat, lon, radiusM].every(Number.isFinite)
  )
    throw new RangeError('Invalid geographic gate');
  const chord = 2 * radius * Math.sin(radiusM / (2 * radius));
  return { ...onSphere(gate), chord2: chord * chord };
}

export function createTimedCourse(course: TimedCourse, start: WorldPoint): Activity {
  const { limitSeconds } = course;
  if (
    !Number.isFinite(limitSeconds) ||
    limitSeconds <= 0 ||
    !Array.isArray(course.gates) ||
    !course.gates.length ||
    course.gates.length > 128
  )
    throw new RangeError('Invalid timed course');
  const gates = Array.from(course.gates, checkedGate);
  let previous = onSphere(start);
  let completed = 0;
  let elapsedSeconds = 0;
  let phase: ActivityStatus['phase'] = 'running';

  return {
    step(dt, point) {
      if (phase !== 'running' || !(dt > 0)) return;
      const end = Math.min(1, (limitSeconds - elapsedSeconds) / dt);
      const next = onSphere(point);
      let fraction = 0;
      while (completed < gates.length) {
        const hit = entryFraction(previous, next, gates[completed]!, fraction);
        if (!(hit <= end)) break;
        fraction = hit;
        completed += 1;
      }
      if (completed === gates.length) {
        phase = 'completed';
        elapsedSeconds += dt * fraction;
      } else {
        elapsedSeconds = Math.min(limitSeconds, elapsedSeconds + dt);
        if (elapsedSeconds >= limitSeconds) phase = 'failed';
      }
      previous = next;
    },
    status: () => ({ kind: 'timed-course', phase, elapsedSeconds, completed, total: gates.length }),
  };
}
