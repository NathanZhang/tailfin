import type { PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import type { FlightSettings } from '@/contracts';
import { FlightSession, type SessionActor } from '@/gameplay/session';
import {
  createFlightDynamics,
  type CreateFlightDynamicsOptions,
} from '@/simulation/flight-dynamics';

interface SceneActor extends SessionActor {
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly attitude: Quaternion;
}

export function createFlightActors(
  options: CreateFlightDynamicsOptions,
  params: FlightSettings,
  camera: PerspectiveCamera,
  locate: (x: number, z: number) => { lat: number; lon: number },
  cloudDensity: (x: number, y: number, z: number, elapsed: number) => number,
) {
  const aircraft: SceneActor = {
    get position() {
      return flightDynamics.aircraftPosition;
    },
    get velocity() {
      return flightDynamics.aircraftVelocity;
    },
    get attitude() {
      return flightDynamics.aircraftQuaternion;
    },
    step(dt, elapsed, controlled) {
      const { x, y, z } = flightDynamics.getMotion();
      flightDynamics.update({
        controlled,
        dt,
        elapsed,
        camera,
        inCloud: cloudDensity(x, y, z, elapsed),
        turnResponse: params.turnResponse,
        autoLevel: params.autoLevel,
        handling: params.handling,
        weather: params.weather,
        autopilot: params.autopilot,
        cameraMode: params.cameraMode,
        flaps: params.flaps,
        region: params.region,
      });
    },
    releaseControls: () => flightDynamics.releaseControls(),
    applyOriginShift: (x, z) => flightDynamics.applyOriginShift(x, z),
    dispose: () => flightDynamics.dispose(),
  };
  const session = new FlightSession(aircraft, locate);
  const flightDynamics = createFlightDynamics({
    ...options,
    initialAircraft: params.aircraft,
    initialRegion: params.region,
    initialCameraMode: params.cameraMode,
    initialAutopilot: params.autopilot,
    initialTargetAltM: params.targetAltitudeMeters,
    isControlled: () => session.controlled === aircraft,
  });
  return { session, aircraft, flightDynamics };
}
