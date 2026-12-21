import type { FlightTelemetry } from '@/contracts';
import { FIGHTER_B_CRUISE } from '@/config/flight-profiles';
import { STATIONS } from '@/simulation/weapon-bay';

// Compare immutable weapon snapshots, not the mutable flight telemetry object.
// Allow the HTML HUD to throttle long bursts while still reporting the last shot.
export function createWeaponMonitor() {
  let previous: FlightTelemetry['weapons'];
  let gun: FlightTelemetry['cannon'];
  return ({ weapons, cannon }: FlightTelemetry, allowBurst = true) => {
    const changed =
      previous?.selected !== weapons?.selected ||
      previous?.phase !== weapons?.phase ||
      previous?.remaining !== weapons?.remaining ||
      previous?.safe !== weapons?.safe ||
      gun?.safe !== cannon?.safe ||
      (gun?.rounds !== cannon?.rounds && (allowBurst || !cannon?.shots || !cannon.rounds));
    if (changed) {
      gun = cannon;
      previous = weapons;
    }
    return changed;
  };
}

export function weaponReadout({ weapons, cannon }: FlightTelemetry) {
  if (!cannon) return null;
  if (weapons?.selected !== 'missile') {
    const { safe, rounds } = cannon;
    return {
      name: 'GUN',
      value: safe ? 'SAFE' : String(rounds).padStart(3, '0'),
      low: safe || rounds < 50,
      empty: !rounds,
    };
  }
  const { phase, remaining, safe, station } = weapons;
  const side = STATIONS[station] === -1 ? 'L' : 'R';
  let value = String(remaining).padStart(2, '0');
  if (safe) value += ' SAFE';
  else if (phase === 'opening') value += ' ' + side + ' BAY';
  else if (phase === 'eject') value += ' AWAY';
  else if (phase === 'closing') value += ' RET';
  return {
    name: FIGHTER_B_CRUISE.weapons.missile,
    value,
    low: safe || remaining < 2,
    empty: remaining === 0 && phase === 'idle',
  };
}
