export const RECORDINGS = {
  piston: 'audio/piston.mp3',
  cabin: 'audio/cabin.mp3',
  flaps: 'audio/flaps.mp3',
  piano: 'audio/grand.mp3',
} as const;

export const AUDIO_CREDITS = 'audio/audio-credits.txt';

export interface TurbofanLayout {
  readonly stationsM: readonly [number, ...number[]];
  readonly blades: number;
  readonly gain: number;
}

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
