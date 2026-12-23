import type { AircraftDefinition } from '@/config/fleet.catalog';
import type { AtmosphereUpdateInput } from '@/contracts';
import type { AtmosphereUniforms } from './atmosphere-uniforms';

export function updateWingLights(
  lights: AircraftDefinition['effects']['wingLights'],
  {
    elapsed,
    attitude,
    aircraftPos,
  }: Pick<AtmosphereUpdateInput, 'elapsed' | 'attitude' | 'aircraftPos'>,
  uniforms: Pick<
    AtmosphereUniforms,
    'uWingLights' | 'uStrobePulse' | 'uPortWingPos' | 'uStbdWingPos'
  >,
) {
  uniforms.uWingLights.value = lights ? 1 : 0;
  if (!lights) {
    uniforms.uStrobePulse.value = 0;
    uniforms.uPortWingPos.value.setScalar(0);
    uniforms.uStbdWingPos.value.setScalar(0);
    return;
  }

  const { rightM, upM, aftM } = lights;
  uniforms.uPortWingPos.value.set(-rightM, upM, aftM).applyQuaternion(attitude).add(aircraftPos);
  uniforms.uStbdWingPos.value.set(rightM, upM, aftM).applyQuaternion(attitude).add(aircraftPos);

  const phase = ((elapsed % 1.35) + 1.35) % 1.35;
  uniforms.uStrobePulse.value =
    phase < 0.045 ? 1 : phase < 0.09 ? Math.exp(-(phase - 0.045) / 0.015) : 0;
}
