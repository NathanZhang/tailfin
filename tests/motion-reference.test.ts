import { describe, expect, it } from 'vitest';
import { HEAVY_CRUISE, LIGHT_CRUISE, type FlightProfile } from '@/config/flight-profiles';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';

const start = { headingDeg: 90, altM: 6100, label: 'Lofoten' };

function runManeuver(profile: FlightProfile) {
  const flight = createFlightModel(profile, { sampleElevation: () => 0 });
  flight.spawn({ ...start, exactAltitude: true });
  flight.setTargetAltitude(7000);
  flight.setFlaps(0.5);
  const dt = 1 / 60;
  let elapsed = 0;
  let peakRollDeg = 0;
  for (let i = 0; i < 150; i++) {
    elapsed += dt;
    const axis = i < 90 ? 1 : 0;
    const step: MotionStep = {
      dt,
      elapsed,
      weather: 'imc-storm',
      inCloud: 0.75,
      turnResponse: 'standard',
      autoLevel: true,
      level: false,
      rollAxis: axis,
      pitchAxis: 0,
      rudderAxis: axis,
      throttleAxis: -axis,
    };
    flight.step(step);
    peakRollDeg = Math.max(peakRollDeg, flight.telemetry.rollDeg);
  }
  return { telemetry: { ...flight.telemetry }, peakRollDeg };
}

describe('fixed-wing flight dynamics invariants', () => {
  it.each([LIGHT_CRUISE, HEAVY_CRUISE])(
    'climbs, banks, decelerates deterministically for $cruiseKt kt profile without a renderer',
    (profile) => {
      const first = runManeuver(profile);
      const replay = runManeuver(profile);
      expect(replay.telemetry).toEqual(first.telemetry);

      const { telemetry, peakRollDeg } = first;
      const cruiseDistance = (profile.cruiseKt * 1852 * 2.5) / 3600;
      expect(telemetry.posY - start.altM).toBeGreaterThan(cruiseDistance * 0.08);
      expect(telemetry.posY - start.altM).toBeLessThan(cruiseDistance * 0.18);
      expect(telemetry.pitchDeg).toBeGreaterThan(0);
      expect(telemetry.headingDeg).toBeGreaterThan(start.headingDeg);
      expect(peakRollDeg).toBeGreaterThan(5);
      expect(telemetry.rollDeg).toBeLessThan(peakRollDeg);
      expect(telemetry.throttle).toBeGreaterThanOrEqual(0);
      expect(telemetry.throttle).toBeLessThan(0.7);
      expect(telemetry.rpm).toBeGreaterThan(0);
      expect(telemetry.gLoad).toBeGreaterThan(0.5);
      expect(telemetry.gLoad).toBeLessThan(2.0);
      expect(telemetry.posX).toBeGreaterThan(100);
    },
  );

  it('scales cruise speed and bank authority consistently between light and heavy profiles', () => {
    const light = runManeuver(LIGHT_CRUISE);
    const heavy = runManeuver(HEAVY_CRUISE);
    expect(heavy.telemetry.tasKt).toBeGreaterThan(light.telemetry.tasKt * 1.8);
    expect(heavy.telemetry.posX).toBeGreaterThan(light.telemetry.posX * 1.8);
    expect(heavy.peakRollDeg).toBeLessThan(light.peakRollDeg);
  });
});
