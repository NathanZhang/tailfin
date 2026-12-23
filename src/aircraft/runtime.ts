import type { ActionController, Vehicle, VehiclePose, VehicleSound } from '@/plugins/sdk';
import type { RiderSlot } from './riders';
import type { AircraftActionSound, AircraftActionStatus } from '@/gameplay/aircraft-action';
import type { DisposableBag } from '@engine/core/disposable';
import type { LoadedGLB } from '@engine/three/asset-loader';
import type * as THREE from 'three/webgpu';
import type { AircraftActionId, AircraftDefinition, FLEET } from '@/config/fleet.catalog';
import type {
  AircraftId,
  AtmosphereCloudsHandle,
  CameraMode,
  WeatherPreset,
  FlightSettings,
  FlightTelemetry,
  SatelliteMapSource,
} from '@/contracts';
import type { AircraftFinish } from '@/config/liveries.catalog';
import type { PaintRig } from './flight-livery';

export interface AircraftEnvironment {
  readonly params: Readonly<FlightSettings>;
  readonly sampleElevation: (x: number, z: number) => number;
  readonly sampleCloudDensity: AtmosphereCloudsHandle['sampleCloudDensityCPU'];
  readonly reflectSky?: AtmosphereCloudsHandle['reflectSky'];
  readonly getSatelliteMapSource: () => SatelliteMapSource | null;
}

interface AssetContext<Assets extends AircraftDefinition['assets']> extends AircraftEnvironment {
  readonly card: Omit<AircraftDefinition, 'assets'> & { readonly assets: Assets };
  readonly bag: DisposableBag;
  loadModel(): Promise<LoadedGLB>;
}

export type AssemblyContext<Id extends AircraftId> = AssetContext<(typeof FLEET)[Id]['assets']>;

export interface AircraftAction extends ActionController {
  readonly id: AircraftActionId;
  readonly sound?: AircraftActionSound | undefined;
  paint?(finish: AircraftFinish): void;
  status(): AircraftActionStatus;
}

export interface Airframe extends Pick<Vehicle, 'seat' | 'eye' | 'soloPortrait' | 'bindLivery'> {
  readonly root: THREE.Object3D;
  readonly exterior: THREE.Object3D;
  readonly rig?: PaintRig;
  readonly riders?: RiderSlot;
  readonly sound?: VehicleSound;
  readonly action?: AircraftAction;
  activate?(): void;
  update?(
    telemetry: FlightTelemetry,
    dt: number,
    elapsed: number,
    wetness: number,
    rain: number,
  ): void;
  preparePreview?(model: THREE.Object3D, bag: DisposableBag): void;
}

export interface AircraftRigUpdateInput {
  dt: number;
  elapsed: number;
  weather: WeatherPreset;
  cameraMode: CameraMode;
  rpm: number;
  throttle: number;
  flapsActual: number;
  aileronDeflection: number;
  elevatorDeflection: number;
  rudderDeflection: number;
  gearActual: number;
  readonly motion?: VehiclePose;
}
