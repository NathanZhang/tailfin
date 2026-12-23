export type { VehicleSound, VehicleAudioBus } from '@/config/vehicle-audio';
import type { VehicleSound } from '@/config/vehicle-audio';
import type { Object3D, Node, PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { AudioProfile } from '@/config/audio-profiles';
import type { CameraProfile } from '@/config/camera-profiles';
import type { FlightProfile } from '@/config/flight-profiles';
import type { MotionCycle } from '@/config/vehicle-motion';
import type { DisposableBag } from '@engine/core/disposable';
import type { LoadedGLB } from '@engine/three/asset-loader';
import type { CameraMode, WeatherPreset } from '@/contracts';

export type {
  MotionDriver,
  MotionOutput,
  IntegratedDriver,
  IntegratedStep,
  MotionStep,
  MotionControls,
  GuidanceStep,
  MotionPose,
  MotionReset,
  MotionCycle,
} from '@/config/vehicle-motion';
export type {
  VehicleMotion,
  IntegratedMotion,
  FixedWingProfile,
  FlightProfile,
  SpeedEnvelope,
} from '@/config/flight-profiles';
export type { FlightEnvelope, FlightInstruments, FlightOptions } from '@/config/flight-envelope';
export { LIGHT_CRUISE, HEAVY_CRUISE, speedsFromMps } from '@/config/flight-profiles';
export { FEET_TO_METERS, METERS_TO_FEET, MPS_TO_KT, KT_TO_MPS } from '@/config/units';
export type { AudioProfile } from '@/config/audio-profiles';
export type { CameraProfile } from '@/config/camera-profiles';
export type { LoadedGLB as Model } from '@engine/three/asset-loader';

export interface ModelAsset {
  readonly model: string;
  readonly requiredNodes: readonly string[];
}

export interface LocalizedText {
  readonly en: string;
  readonly [locale: string]: string;
}

export interface FlightPhotos {
  readonly exterior: string;
  readonly cockpit: string;
}
export type PairingArt =
  | string
  | (FlightPhotos & { readonly liveries?: Readonly<Record<string, FlightPhotos>> });
type Covers = Readonly<Record<string, PairingArt>>;

export interface LiverySpec {
  readonly id: string;
  readonly name: LocalizedText;
  readonly photos?: FlightPhotos;
  readonly colors: readonly [string, string];
}

export interface VehicleSpec {
  readonly category?: 'general' | 'airliner' | 'transport' | 'mount';
  readonly manufacturer: string;
  readonly model: string;
  readonly tag: string;
  readonly aliases?: readonly string[];
  readonly span: number;
  readonly art: string;
  readonly covers?: Covers;
  readonly assets: ModelAsset;
  readonly motion: FlightProfile;
  readonly retractableGear?: boolean;
  readonly camera: CameraProfile;
  readonly audio: AudioProfile;
  readonly shadowHalfExtentM: number;
  readonly seat?: string;
  readonly ridersEnabled?: boolean;
  readonly liveries?: readonly LiverySpec[];
  readonly primary?: {
    readonly label: LocalizedText;
    readonly active: LocalizedText;
    readonly follow: boolean;
  };
  load(): Promise<{ createVehicle(context: VehicleContext): Vehicle }>;
}

export interface RiderSpec {
  readonly name: LocalizedText;
  readonly seats: readonly string[];
  readonly covers?: Covers;
  readonly assets: ModelAsset;
  load(): Promise<{ createRider(context: RiderContext): Rider }>;
}

export interface TailfinPlugin {
  readonly apiVersion: 1;
  readonly id: string;
  readonly vehicles: Readonly<Record<string, VehicleSpec>>;
  readonly riders: Readonly<Record<string, RiderSpec>>;
}

export interface SeatMotion {
  readonly pitchRad: number;
  readonly bankRightRad: number;
  readonly heaveG: number;
  readonly brace?: number;
}

export interface Seat {
  readonly anchor: Object3D;
  readonly fixedSightline?: boolean;
  readonly forwardLeanRad?: number;
  readonly motion?: SeatMotion;
  readonly leftGrip: Object3D;
  readonly rightGrip: Object3D;
  readonly leftStep: Object3D;
  readonly rightStep: Object3D;
  setOccupied?(occupied: boolean): void;
}

export interface VehiclePose {
  readonly greeting?: { readonly progress: number; readonly bearingRad: number };
  readonly dt: number;
  readonly elapsed: number;
  readonly weather: WeatherPreset;
  readonly cameraMode: CameraMode;
  readonly speedMps: number;
  readonly flapsActual?: number;
  readonly gearActual?: number;
  readonly gLoad?: number;
  readonly verticalSpeedMps: number;
  readonly pitchRad: number;
  readonly pitchRateRadS?: number;
  readonly bankRightRad: number;
  readonly throttle: number;
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
  readonly cycle: MotionCycle | undefined;
}

export interface VehicleContext {
  readonly id: string;
  readonly model: LoadedGLB;
  readonly bag: DisposableBag;
  readonly reflectSky?: RiderContext['reflectSky'];
  readonly lighting: { readonly sunElevation: number; readonly sunAzimuth: number };
  readonly reduceFlashes: () => boolean;
  readonly sampleElevation: (x: number, z: number) => number;
}

export interface ActionController {
  readonly world: Object3D;
  readonly following: boolean;
  readonly fStop?: number | undefined;
  readonly climbM?: number;
  readonly shadowFocus?: Vector3 | undefined;
  prepare?(draw: () => void): void;
  status(): { busy: boolean; elapsedSeconds: number; following: boolean };
  trigger(follow: boolean): boolean;
  step(
    dt: number,
    velocity: Vector3,
    wind: { readonly x: number; readonly z: number },
    camera: PerspectiveCamera,
  ): boolean;
  rebase(reproject: (x: number, z: number) => { x: number; z: number }): void;
  releaseView(): void;
  orbit(dx: number, dy: number): void;
  zoom(delta: number): void;
  reset(): void;
}

export interface VehicleAction extends ActionController {
  readonly id: 'primary';
}

export interface Vehicle {
  readonly root: Object3D;
  readonly exterior: Object3D;
  readonly seat?: Seat;
  bindLivery?(exterior: Object3D, bag: DisposableBag, preview: boolean): (id: string) => void;
  readonly eye?: Object3D;
  readonly soloPortrait?: { readonly focus: Object3D; readonly distanceM: number };
  readonly action?: VehicleAction;
  readonly sound?: VehicleSound;
  animate(pose: VehiclePose): void;
  preparePreview?(model: Object3D, bag: DisposableBag): void;
  activate?(): void;
}

export interface RiderContext {
  readonly id: string;
  readonly reflectSky?: (at: Node<'vec3'>, ray: Node<'vec3'>) => Node<'vec3'>;
  readonly model: LoadedGLB;
  readonly seat: Seat;
  readonly seatType?: string;
  readonly bag: DisposableBag;
}

export interface Rider {
  readonly canWave?: boolean;
  readonly eye?: Object3D;
  mount?(): void;
  readonly root: Object3D;
  animate(pose: VehiclePose): void;
}
