import type { JetTelemetry } from '@/config/flight-profiles';
import type { AircraftActionControls, AircraftActionSound } from '@/gameplay/aircraft-action';
import type { AircraftId } from '@/config/fleet.catalog';
import type { AircraftFinish } from '@/config/liveries.catalog';
import type { CloudBudget, QualityMode, QualityStatus } from '@engine/core/flight-quality';
import type { ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import type * as THREE from 'three/webgpu';

export type WeatherPreset =
  | 'sky-clear'
  | 'golden-cumulus'
  | 'clear-alpine'
  | 'overcast-rain'
  | 'thunderstorm'
  | 'imc-storm';

export interface WeatherOptionSpec {
  readonly id: WeatherPreset;
  readonly label: string;
  readonly tag: string;
}

export interface WeatherStyle {
  cloudBase: number;
  cloudTop: number;
  coverageBias: number;
  coverageScale: number;
  densityMultiplier: number;
  extinctionSigma: number;
  overcastMix: number;
  stormDarkening: number;
  sunVisibility: number;
  cirrusStrength: number;
  aerialExtinction: number;
  rainIntensity: number;
  rainWetness: number;
  windSpeedX: number;
  windSpeedZ: number;
  heroClearance: number;
  sunIntensityScale: number;
  hemiIntensityScale: number;
  imcCoreStrength: number;
}

export type TimeOfDayPresetId = 'dawn' | 'midday' | 'sunset' | 'dusk' | 'night';

export interface TimeOfDayPresetSpec {
  readonly id: TimeOfDayPresetId;
  readonly label: string;
  readonly sunElevation: number;
  readonly sunAzimuth: number;
}

export type { AircraftId };
export type CameraMode =
  | 'chase'
  | 'cockpit'
  | 'wing'
  | 'airToAir'
  | 'valley'
  | 'survey'
  | 'formation';

export type RegionPreset = 'swiss-alps' | 'norwegian-fjords' | 'sf-bay' | 'open-ocean';

export type RealEarthLandRegionId = 'swiss-alps' | 'norwegian-fjords' | 'sf-bay';

export type MusicProgram = 'first-light' | 'salt-air' | 'nocturne' | 'driftwood';
export type RadioStationId =
  | MusicProgram
  | 'off'
  | 'swiss-jazz'
  | 'swiss-classic'
  | 'paradise-mellow'
  | 'paradise-world'
  | 'radio-paradise';

export type RadioPlaybackState = 'off' | 'connecting' | 'playing' | 'error';

export interface RadioStationSpec {
  readonly id: RadioStationId;
  readonly label: string;
  readonly callsign: string;
  readonly freqMhz: string;
  readonly genre: string;
  readonly streamUrl: string | null;
  readonly program?: MusicProgram;
}

export interface RadioStatus {
  readonly stationId: RadioStationId;
  readonly volume: number;
  readonly state: RadioPlaybackState;
}

export type AltitudeMode = 'ALT' | 'CLB' | 'DES';

export interface AltitudeState {
  readonly selectedAltM: number;
  readonly effectiveTargetAltM: number;
  readonly currentAltM: number;
  readonly msaFloorM: number;
  readonly msaActive: boolean;
  readonly mode: AltitudeMode;
}

export interface SurveyTarget {
  readonly x: number;
  readonly z: number;
  readonly elevation?: number;
  readonly fov: number;
}

export interface FlightView {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
  readonly target?: SurveyTarget;
}

export interface TeleportLocationInput {
  readonly exactAltitude?: boolean;
  readonly target?: SurveyTarget;
  readonly view?: FlightView;
  readonly frameDestination?: boolean;
  readonly lat: number;
  readonly lon: number;
  readonly label: string;
  readonly regionTag?: string;
  readonly id?: string;
  readonly headingDeg?: number;
  readonly recommendedAltM?: number;
}

export interface NavigationStatusEvent {
  readonly activeLocationId: string | null;
  readonly locationLabel: string;
  readonly locationTag: string;
  readonly isNavigating: boolean;
}

export type TurnResponse = 'gentle' | 'standard' | 'quick';

export interface FlightSettings {
  turnResponse: TurnResponse;
  autoLevel: boolean;
  actionCamera: boolean;
  atlasWeather: boolean;
  reduceFlashes: boolean;
  effectsVolume: number;
  aircraft: AircraftId;
  weather: WeatherPreset;
  sunElevation: number;
  sunAzimuth: number;
  cloudCoverage: number;
  cameraMode: CameraMode;
  autopilot: boolean;
  region: RegionPreset;
  targetAltitudeMeters: number;
  flaps: number;
  radioStation: RadioStationId;
  radioVolume: number;
}

export interface RealEarthRegionSpec {
  readonly id: RealEarthLandRegionId;
  readonly label: string;
  readonly icao: string;
  readonly waypointName: string;
  readonly worldCenter: { readonly x: number; readonly z: number };
  readonly sizeMeters: number;
  readonly geoCenter: { readonly lat: number; readonly lon: number };
  readonly description: string;
}

export interface RegionSpawnSpec {
  readonly id: RegionPreset;
  readonly label: string;
  readonly shortLabel: string;
  readonly icao: string;
  readonly waypointName: string;
  readonly x: number;
  readonly z: number;
  /** Right-handed Y-up yaw in radians: 0 = North (-Z), +yaw = West (-X), -yaw = East (+X). */
  readonly yaw: number;
  readonly flaps: number;
}

export interface GrandTourWaypoint {
  readonly name: string;
  readonly icao: string;
  readonly region: RegionPreset;
  readonly x: number;
  readonly z: number;
}

export interface FlightTelemetry {
  jet?: JetTelemetry | undefined;
  /** Signed horizontal velocity along the nose during powered lift. */
  forwardMps?: number | undefined;
  iasKt: number;
  tasKt: number;
  altFt: number;
  aglFt: number;
  vsiFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  throttle: number;
  rpm: number;
  aoaDeg: number;
  gLoad: number;
  flaps: number;
  gearActual: number;
  stall: boolean;
  onGround: boolean;
  weather: WeatherPreset;
  inCloud: number;
  posX: number;
  posY: number;
  posZ: number;
  region: RegionPreset;
  oatC: number;
  baroInHg: number;
  activeWaypoint: string;
  tourWaypointIndex: number | null;
  lat: number;
  lon: number;
  locationLabel: string;
  locationTag: string;
  selectedAltM: number;
  msaFloorM: number;
  msaActive: boolean;
  altMode: AltitudeMode;
  radioStation?: RadioStationId;
  radioState?: RadioPlaybackState;
}

export interface CameraShotSpec {
  readonly id: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly mode: CameraMode;
  readonly label: string;
}

export type AerialPerspectiveApplyFn = (
  surfaceColor: THREE.Node<'vec3'>,
  worldPos: THREE.Node<'vec3'>,
) => THREE.Node<'vec3'>;

export type CloudReflectionSampleFn = (
  position: THREE.Node<'vec3'>,
  direction: THREE.Node<'vec3'>,
  sky: THREE.Node<'vec3'>,
) => THREE.Node<'vec3'>;

export type CloudShadowSampleFn = (
  worldPosXZ: THREE.Node<'vec2'>,
  groundHeight?: THREE.Node<'float'>,
) => THREE.Node<'float'>;

interface SceneStep extends Pick<FlightDynamicsUpdateInput, 'dt' | 'elapsed'> {
  attitude: THREE.Quaternion;
  aircraftPos: THREE.Vector3;
}

export interface AtmosphereUpdateInput extends SceneStep {
  aircraft: AircraftId | null;
  camera: THREE.PerspectiveCamera;
  shadowFocus?: THREE.Vector3 | undefined;
  aircraftVel: THREE.Vector3;
  cameraMode: CameraMode;
  weather: WeatherPreset;
  sunElevation: number;
  sunAzimuth: number;
  cloudCoverage: number;
  cloudsVisible: boolean;
  weatherFxVisible: boolean;
  region: RegionPreset;
}

export interface AtmosphereCloudsHandle {
  readonly group: THREE.Group;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly lightningLight: THREE.PointLight;
  readonly sunDirection: THREE.Vector3;
  readonly applyAerialPerspective: AerialPerspectiveApplyFn;
  readonly sampleCloudShadow: CloudShadowSampleFn;
  readonly sampleCloudReflection: CloudReflectionSampleFn;
  readonly reflectSky: (at: THREE.Node<'vec3'>, ray: THREE.Node<'vec3'>) => THREE.Node<'vec3'>;
  readonly cloudTransmission: (to: THREE.Node<'vec3'>) => THREE.Node<'float'>;
  createVolumetricCloudCompositeNode(
    sceneColorNode: THREE.Node<'vec4'>,
    sceneDepthNode: THREE.TextureNode,
    camera: THREE.PerspectiveCamera,
  ): THREE.Node<'vec4'>;
  updateCloudPass?(
    renderer: THREE.WebGPURenderer,
    camera: THREE.PerspectiveCamera,
    sceneDepthTexture?: THREE.Texture | null,
  ): void;
  setCloudBudget(budget: CloudBudget): void;
  resetTemporalHistory?(): void;
  shiftOrigin(shiftX: number, shiftZ: number): void;
  resetWeatherOrigin(aircraft: THREE.Vector3, lat: number, lon: number): void;
  sampleCloudDensityCPU(x: number, y: number, z: number, elapsed: number): number;
  getLightningFlashIntensity(): number;
  getStrikeCount(): number;
  getRainIntensity(): number;
  getRainWetness(): number;
  getSunColor(): THREE.Color;
  getSkyColor(): THREE.Color;
  getWindStrength(): number;
  readonly windVelocity: { readonly x: number; readonly z: number };
  update(input: AtmosphereUpdateInput): void;
  dispose(): void;
}

export interface TerrainTileStats {
  readonly baseTilesLoaded: number;
  readonly baseTilesTotal: number;
  readonly detailTilesLoaded: number;
  readonly detailTilesPending: number;
  readonly failedTiles: number;
  readonly fallbackActive: boolean;
  readonly activeRegion: RegionPreset;
  readonly nearestIslandName?: string;
}

export interface SatelliteMapSource {
  readonly image: HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface TerrainWorldUpdateInput extends SceneStep {
  gearClearanceM?: number | undefined;
  cameraPos: THREE.Vector3;
  cameraDirection: THREE.Vector3;
  lens: { distance: number; width: number } | undefined;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  horizonColor: THREE.Color;
  horizonWarmColor: THREE.Color;
  rainWetness: number;
  windStrength: number;
  lightningFlash: number;
  latitude: number;
  lightningPos: THREE.Vector3;
}

export interface TerrainWorldHandle {
  readonly terrainGroup: THREE.Group;
  /** Resolves after the initial base imagery and elevation preload or its timeout. */
  readonly readyPromise: Promise<void>;
  setTerrainVisible(visible: boolean): void;
  setOceanVisible?(visible: boolean): void;
  sampleElevation(x: number, z: number): number;
  getTileStats(): TerrainTileStats;
  getSatelliteMapSource(): SatelliteMapSource | null;
  update(input: TerrainWorldUpdateInput): void;
  dispose(): void;
}

export interface FlightDynamicsUpdateInput {
  controlled?: boolean;
  turnResponse: TurnResponse;
  autoLevel: boolean;
  dt: number;
  elapsed: number;
  camera: THREE.PerspectiveCamera;
  weather: WeatherPreset;
  inCloud: number;
  autopilot: boolean;
  cameraMode: CameraMode;
  flaps: number;
  region: RegionPreset;
}

export interface FlightDynamicsHandle {
  readonly aircraftPosition: THREE.Vector3;
  readonly aircraftVelocity: THREE.Vector3;
  readonly aircraftQuaternion: THREE.Quaternion;
  attachAircraft(root: THREE.Object3D, id: AircraftId): void;
  setRegion(region: RegionPreset): void;
  setCameraMode(mode: CameraMode): void;
  setAutopilot(enabled: boolean): void;
  setFlaps(flaps: number): void;
  setCockpitLook(yawDeg: number, pitchDeg: number): void;
  getTelemetry(): FlightTelemetry;
  update(input: FlightDynamicsUpdateInput): FlightTelemetry;
  reset(): void;
  dispose(): void;
}

export interface G1000AvionicsHandle {
  readonly pfdTexture: THREE.CanvasTexture;
  readonly mfdTexture: THREE.CanvasTexture;
  setSatelliteMapSource?(source: SatelliteMapSource): void;
  update(dt: number, elapsed: number, telemetry: FlightTelemetry, isCockpitView?: boolean): void;
  dispose(): void;
}

export interface FlightAudioHandle {
  readonly isUnlocked: boolean;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  unlock(): void;
  triggerThunder(distanceMeters?: number, pan?: number): void;
  clearThunder(): void;
  setRadioStation?(id: RadioStationId): void;
  setRadioVolume?(volume: number): void;
  getRadioState?(): RadioStatus;
  update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
    aircraft: AircraftId | null,
    front: number,
    selectedFlaps: number,
    action?: AircraftActionSound,
  ): void;
  dispose(): void;
}

export interface FlightMetrics {
  readonly aircraft: AircraftId;
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly isWebGPU: boolean;
  readonly readyMs: number;
  readonly weather: WeatherPreset;
  readonly cameraMode: CameraMode;
  readonly region: RegionPreset;
  readonly cruiseAltitudeMeters: number;
  readonly autopilot: boolean;
  readonly telemetry: FlightTelemetry;
  readonly tileStats: TerrainTileStats;
}

export interface GearState {
  readonly down: boolean;
  /** Extension, from retracted (0) to fully deployed (1). */
  readonly position: number;
}

export interface FlightCommands {
  getGearState(): GearState;
  toggleGear(): void;
  getGamepadConnected(): boolean;
  setTurnResponse(response: TurnResponse): void;
  setAutoLevel(enabled: boolean): void;
  setShot(shotId: number): void;
  setWeather(weather: WeatherPreset): void;
  setAtlasWeather(enabled: boolean): void;
  setRegion(region: RegionPreset): void;
  setTimeOfDay(sunElevation: number, sunAzimuth?: number): void;
  setCloudCoverage(coverage: number): void;
  setAutopilot(enabled: boolean): void;
  setFlaps(flaps: number): void;
  setCockpitLook(yawDeg: number, pitchDeg: number): void;
  setRadio(stationId: RadioStationId): void;
  setRadioVolume(volume: number): void;
  teleportToLocation(loc: TeleportLocationInput): void;
  flyToRandomLandmark(): void;
  setTargetAltitude(meters: number): number;
  getAltitudeState(): AltitudeState;
  getTelemetry(): FlightTelemetry;
  getMetrics(): FlightMetrics;
  reset(): void;
}

export interface FlightMapCoverage {
  dem: number;
  imagery: number;
  detailZoom: number;
  detailMeters: number;
  atlasVersion: string;
  surface: number;
  buildings: number;
  lights: number;
}

export type InspectionView = 'overview' | 'profile' | 'tail' | 'above';
export interface FinishPreview {
  paint(finish: AircraftFinish): void;
  pose(view: InspectionView): void;
  orbit(deltaX: number, deltaY: number): void;
  zoom(factor: number): void;
  dispose(): void;
}

export interface FlightRuntime extends FlightCommands, AircraftActionControls {
  startCourse(course: import('@/gameplay/timed-course').TimedCourse): void;
  getActivity(): import('@/gameplay/session').SessionStatus;
  endActivity(): void;
  getFinish(id: AircraftId): AircraftFinish;
  applyFinish(id: AircraftId, finish: AircraftFinish): boolean;
  getAircraftCover(id: AircraftId, signal: AbortSignal): Promise<string | undefined>;
  inspectAircraft(
    id: AircraftId,
    canvas: HTMLCanvasElement,
    signal: AbortSignal,
  ): Promise<FinishPreview | undefined>;
  beginCaptureTake(spanMeters: number): Promise<FlightMapCoverage>;
  endCaptureTake(): void;
  prepareCaptureFrame(): Promise<FlightMapCoverage>;
  setReducedFlashes(value: boolean): void;
  setEffectsVolume(value: number): void;
  setQuality(mode: QualityMode): void;
  getQuality(): QualityStatus;
  onLightningFrame(trigger: () => void): () => void;
  capturePhoto(): Promise<Blob>;
  getView(): FlightView;
  setAircraft(id: AircraftId): Promise<void>;
  readonly controller: ThreeWebGPUController;
  cycleWeather(): void;
  cycleTimeOfDay(): void;
  cycleRadio(): void;
  toggleAudioMute(): void;
}

export type CockpitToastEvent =
  | {
      type: 'navigation';
      id: string | null;
      name: string;
      lat: number;
      lon: number;
      altitude: number;
    }
  | { type: 'altitude'; selected: number; floor: number | null }
  | { type: 'weather'; id: WeatherPreset; tag: string }
  | { type: 'time'; id: TimeOfDayPresetId; elevation: number }
  | { type: 'radio'; station: RadioStationId };

export interface FlightEvents {
  onRadioState?: (status: RadioStatus) => void;
  initialQuality?: QualityMode;
  onQuality?: (value: QualityStatus) => void;
  onParamsSync?: (patch: Partial<FlightSettings>) => void;
  onTelemetry?: (telemetry: FlightTelemetry) => void;
  onCockpitToast?: (toast: CockpitToastEvent) => void;
  onNavigationState?: (nav: NavigationStatusEvent) => void;
  onAudioMuteChange?: (muted: boolean) => void;
}
