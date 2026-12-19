export const RECORDINGS = {
  piston: 'audio/piston.mp3',
  cabin: 'audio/cabin.mp3',
  flaps: 'audio/flaps.mp3',
  piano: 'audio/grand.mp3',
  intake: 'audio/f135/engine-intake.wav',
  exhaust: 'audio/f135/engine-exhaust.wav',
  reheat: 'audio/f135/reheat.wav',
  ignition: 'audio/f135/reheat-ignite.wav',
} as const;

export const FIGHTER_SOUND_LICENSE = 'audio/f135/License.txt';
export const AUDIO_CREDITS = 'audio/audio-credits.txt';

export interface TurbofanLayout {
  /** Signed engine positions across the wing, relative to the centreline. */
  readonly stationsM: readonly [number, ...number[]];
  readonly blades: number;
  readonly gain: number;
}

/** Independent layer gains let a vehicle opt out of engines and cabin recordings. */
export interface AudioProfile {
  readonly pistonGain: number;
  readonly turbofans: TurbofanLayout | null;
  readonly cabinGain: number;
  readonly flapMotor: boolean;
  readonly cabinCutoffHz: number;
  readonly cabinResonanceDb: number;
  readonly windRangeKt: number;
  readonly windGain: number;
}

export const OPEN_AIR = { windRangeKt: 145, windGain: 0.412 } as const;

export const PISTON_AUDIO: AudioProfile = {
  ...OPEN_AIR,
  pistonGain: 1,
  turbofans: null,
  cabinGain: 0,
  flapMotor: false,
  cabinCutoffHz: 1290,
  cabinResonanceDb: 2.7,
};

export const TURBOFAN_AUDIO: AudioProfile = {
  pistonGain: 0,
  turbofans: { stationsM: [-9.62, 9.62], blades: 22, gain: 1 },
  cabinGain: 1,
  flapMotor: true,
  cabinCutoffHz: 920,
  cabinResonanceDb: 1.4,
  windRangeKt: 248,
  windGain: 0.325,
};

export const FIGHTER_AUDIO: AudioProfile = {
  ...TURBOFAN_AUDIO,
  turbofans: { stationsM: [0], blades: 22, gain: 1.18 },
  cabinGain: 0,
  flapMotor: false,
  cabinCutoffHz: 1150,
  cabinResonanceDb: 2.4,
  // Leave headroom through 700 KIAS with the mixer’s 45 kt onset and 1.16 cap.
  windRangeKt: 570,
};
