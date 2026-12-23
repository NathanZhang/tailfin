import type { CameraMode } from '@/contracts';

export const CHASE_ZOOM = { min: 0.18, max: 4 } as const;
export const CHASE_PAN_LIMIT = 0.56;

type Offset = readonly [rightM: number, upM: number, aftM: number];
type WingMount =
  | {
      readonly kind: 'wing' | 'portrait';
      readonly fStop?: number;
      readonly zoomLiftM?: number;
      readonly eyeM: Offset;
      readonly targetM: Offset;
      readonly fov: number;
    }
  | {
      readonly kind: 'window';
      readonly eyeM: Offset;
      readonly yawRad: number;
      readonly reachM: number;
      readonly targetHeightM: number;
      readonly fov: number;
    };

export interface CameraProfile {
  readonly formationSpanM: number;
  readonly exterior: Readonly<
    Record<
      'chase' | 'airToAir' | 'valley',
      {
        readonly distance: number;
        readonly lead: number;
        readonly minAspect?: number;
        readonly yawOffset?: number;
        readonly pitchOffset?: number;
      }
    >
  >;
  readonly cockpit: {
    readonly open?: boolean;
    readonly lookLeanM?: number;
    readonly pitchDeg: number;
    readonly fov: number;
    readonly shadowHalfExtentM: number;
    readonly eyeOffsetM: Offset;
  } | null;
  readonly wing: WingMount | null;
}

export const LIGHT_CAMERA: CameraProfile = {
  formationSpanM: 11.68,
  exterior: {
    chase: { distance: 1, lead: 1 },
    airToAir: { distance: 1, lead: 1 },
    valley: { distance: 1, lead: 1 },
  },
  cockpit: { pitchDeg: -4.5, fov: 60, shadowHalfExtentM: 2.35, eyeOffsetM: [0, 0.08, -0.03] },
  wing: { kind: 'wing', eyeM: [-7.95, 1.32, 2.35], targetM: [0.9, -0.15, -3.6], fov: 50 },
};

export const HEAVY_CAMERA: CameraProfile = {
  formationSpanM: 73.8,
  exterior: {
    chase: { distance: 7.15, lead: 3.2 },
    airToAir: { distance: 8.2, lead: 5.7 },
    valley: { distance: 7.15, lead: 5.7 },
  },
  cockpit: { pitchDeg: -13, fov: 66, shadowHalfExtentM: 2.35, eyeOffsetM: [0, 0.08, -0.03] },
  wing: {
    kind: 'window',
    eyeM: [-3.11, 0.585, -15.2],
    yawRad: 0.72,
    reachM: 19,
    targetHeightM: -2.4,
    fov: 58,
  },
};

export const TRANSPORT_CAMERA: CameraProfile = {
  formationSpanM: 53,
  exterior: {
    chase: { distance: 5.7, lead: 2.7 },
    airToAir: { distance: 6.7, lead: 4.6 },
    valley: { distance: 5.6, lead: 4.6 },
  },
  cockpit: { pitchDeg: -13, fov: 65, shadowHalfExtentM: 2.6, eyeOffsetM: [0, 0, 0] },
  wing: { kind: 'wing', eyeM: [-27.59, -0.99, -3.68], targetM: [-3.75, 0.32, -7.33], fov: 58 },
};

export const SUPER_HEAVY_CAMERA: CameraProfile = {
  formationSpanM: 89,
  exterior: {
    chase: { distance: 8.24, lead: 4.31, minAspect: 1.1 },
    airToAir: { distance: 9.58, lead: 6.58, minAspect: 1.46 },
    valley: { distance: 8.6, lead: 6.12, minAspect: 0.93 },
  },
  cockpit: { pitchDeg: -15, fov: 69, shadowHalfExtentM: 2.8, eyeOffsetM: [0, 0, 0] },
  wing: { kind: 'wing', eyeM: [-45.8, 5.68, 10.54], targetM: [-4.14, 5.72, -7.78], fov: 51 },
};

export function resolveCamera(profile: CameraProfile, mode: CameraMode): CameraMode {
  if ((mode === 'cockpit' || mode === 'wing') && !profile[mode]) return 'chase';
  return mode;
}

export function cameraLabel(
  profile: CameraProfile,
  mode: CameraMode,
): CameraMode | 'window' | 'saddle' | 'portrait' {
  if (mode === 'cockpit' && profile.cockpit?.open) return 'saddle';
  if (mode === 'wing' && profile.wing?.kind === 'portrait') return 'portrait';
  return mode === 'wing' && profile.wing?.kind === 'window'
    ? 'window'
    : resolveCamera(profile, mode);
}

export function isCabinView(profile: CameraProfile, mode: CameraMode): boolean {
  const label = cameraLabel(profile, mode);
  return label === 'cockpit' || label === 'window';
}
