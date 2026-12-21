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
  readonly cloudTransmission?: AtmosphereCloudsHandle['cloudTransmission'];
  readonly reflectSky?: AtmosphereCloudsHandle['reflectSky'];
  readonly getSatelliteMapSource: () => SatelliteMapSource | null;
}

interface AssetContext<Assets extends AircraftDefinition['assets']> extends AircraftEnvironment {
  readonly card: Omit<AircraftDefinition, 'assets'> & { readonly assets: Assets };
  readonly bag: DisposableBag;
  loadModel(): Promise<LoadedGLB>;
}

/** Variants share an assembler when they share assets, even with different flight profiles. */
export type AssemblyContext<Id extends AircraftId> = AssetContext<(typeof FLEET)[Id]['assets']>;

/** Attached for the active airframe only. The simulation clock is the sole animation clock. */
export interface AircraftAction {
  readonly id: AircraftActionId;
  readonly conversion?: number;
  readonly world: THREE.Object3D;
  readonly following: boolean;
  readonly sound?: AircraftActionSound | undefined;
  readonly shadowFocus?: THREE.Vector3 | undefined;
  /** Prepare transient meshes with the live scene's lighting and sample count offscreen. */
  prepare?(draw: () => void): void;
  paint?(finish: AircraftFinish): void;
  status(): AircraftActionStatus;
  trigger(follow: boolean): boolean;
  step(
    dt: number,
    velocity: THREE.Vector3,
    wind: { readonly x: number; readonly z: number },
    camera: THREE.PerspectiveCamera,
  ): boolean;
  rebase(reproject: (x: number, z: number) => { x: number; z: number }): void;
  releaseView(): void;
  orbit(dx: number, dy: number): void;
  zoom(delta: number): void;
  reset(): void;
}

export interface WeaponSound {
  motor: number;
  pan: number;
  impact: number;
}

export interface AircraftWeapons {
  readonly sound: WeaponSound;
  readonly world: THREE.Group;
  readonly exhaustRoot: THREE.Group | null;
  step(
    dt: number,
    velocity: THREE.Vector3,
    wind: { readonly x: number; readonly z: number },
    camera: THREE.PerspectiveCamera,
    telemetry: FlightTelemetry,
  ): void;
  rebase: AircraftAction['rebase'];
  prepare(draw: () => void): void;
  reset(): void;
}

/** An assembled aircraft stays detached until a selection is committed. */
export interface Airframe {
  readonly root: THREE.Object3D;
  readonly exterior: THREE.Object3D;
  readonly rig: PaintRig;
  readonly action?: AircraftAction;
  readonly weapons?: AircraftWeapons;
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
  /** 0 = retracted, 1 = extended. Fixed-gear airframes ignore this. */
  gearActual: number;
}
