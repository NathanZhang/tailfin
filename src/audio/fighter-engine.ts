import type { AirframeMix } from './listener-mix';

// The intake projects forward. The low-frequency plume and the shock
// spectrum have different lobes, and only part of each reaches the pilot.
export function fighterLevels(mix: AirframeMix) {
  const { cabin, front, jet, proximity } = mix;
  const spool = jet?.spool ?? 0;
  const burn = jet?.afterburner ?? 0;
  const aft = 1 - front;
  const direct = (cabin ? 0.31 : mix.mode === 'valley' ? 0.7 : 1) * proximity;
  const power = jet ? direct * (0.18 + 0.82 * spool ** 1.6) : 0;
  const plume = direct * (cabin ? 0.82 : 0.42 + 0.58 * aft);
  return {
    intake: power * (0.22 + 0.87 * front),
    exhaust: power * (0.19 + 0.34 * aft) * (1 - 0.52 * (jet?.conversion ?? 0)),
    reheat: plume * burn * 0.235,
    // The initial pressure front leads the sustained roar.
    ignition: plume * Math.min(1, burn * 4) * 0.94,
    intakeRate: 0.46 + 0.54 * spool,
    exhaustRate: 0.54 + 0.38 * spool + 0.06 * burn,
    // Shift the broad shock peak with nozzle pressure and listener angle.
    shockRate: 0.59 + 0.24 * aft + 0.15 * burn,
  };
}

// Require a genuine dry-to-lit transition. Attaching a listener to an
// already burning jet or resuming after an audio gap must not replay it.
export function ignitionDetector() {
  let armed = false;
  let lastTime = -Infinity;
  let lastAircraft: AirframeMix['aircraft'] = null;
  return (now: number, mix: AirframeMix) => {
    const burn = mix.jet?.afterburner ?? 0;
    if (lastAircraft !== mix.aircraft || now - lastTime > 0.35 || !mix.jet) armed = false;
    lastTime = now;
    lastAircraft = mix.aircraft;
    if (mix.jet && burn < 0.003) armed = true;
    if (!armed || burn < 0.05) return false;
    armed = false;
    return true;
  };
}
