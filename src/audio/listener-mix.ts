import { OPEN_AIR } from '@/config/audio-profiles';
import { isCabinView, resolveCamera } from '@/config/camera-profiles';
import { FLEET } from '@/config/fleet.catalog';
import type { AircraftId, CameraMode, FlightTelemetry } from '@/contracts';

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(value, high));
}

function inRange(value: number) {
  return value >= 0 && value <= 1;
}

/** Detached listeners keep weather and relative wind, without the vehicle's instruments. */
export function listenerMix(
  aircraft: AircraftId | null,
  mode: CameraMode,
  telemetry: Pick<FlightTelemetry, 'jet' | 'iasKt' | 'rpm' | 'throttle' | 'stall' | 'weather'>,
  rainIntensity: number,
  front: number,
  proximity = 1,
) {
  const vehicle = aircraft === null ? null : FLEET[aircraft];
  const profile = vehicle?.audio ?? null;
  const wind = profile ?? OPEN_AIR;
  const jet = vehicle?.family === 'fighter' ? telemetry.jet : undefined;
  const airspeed = Number.isFinite(telemetry.iasKt) ? telemetry.iasKt : 0;
  return {
    jet:
      jet && inRange(jet.spool) && inRange(jet.afterburner) && inRange(jet.conversion)
        ? jet
        : undefined,
    aircraft,
    profile,
    mode: vehicle ? resolveCamera(vehicle.camera, mode) : 'chase',
    cabin: vehicle !== null && isCabinView(vehicle.camera, mode),
    front,
    proximity,
    rpm: vehicle && Number.isFinite(telemetry.rpm) ? telemetry.rpm : 0,
    throttle:
      vehicle && Number.isFinite(telemetry.throttle) ? clamp(telemetry.throttle, 0.1, 1.0) : 0,
    stall: vehicle !== null && telemetry.stall,
    rain: clamp(rainIntensity, telemetry.weather === 'imc-storm' ? 0.94 : 0, 1),
    speed: clamp((airspeed - 45) / wind.windRangeKt, 0, 1.16) * (0.36 + 0.64 * proximity),
    windGain: wind.windGain,
  } as const;
}

export type AirframeMix = ReturnType<typeof listenerMix>;
