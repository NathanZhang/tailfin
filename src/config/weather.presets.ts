import type {
  TimeOfDayPresetSpec,
  WeatherOptionSpec,
  WeatherPreset,
  WeatherStyle,
} from '@/contracts';

export interface SkyClearOptionSpec {
  readonly id: 'sky-clear';
  readonly label: string;
  readonly tag: string;
}

export const SKY_CLEAR_OPTION: SkyClearOptionSpec = {
  id: 'sky-clear',
  label: 'SKC',
  tag: 'Sky Clear',
} as const;

export const WEATHER_OPTIONS: readonly WeatherOptionSpec[] = [
  SKY_CLEAR_OPTION,
  { id: 'golden-cumulus', label: 'Golden Cumulus', tag: 'VFR' },
  { id: 'clear-alpine', label: 'Clear Alpine', tag: 'CAVOK' },
  { id: 'overcast-rain', label: 'Overcast Rain', tag: 'MVFR' },
  { id: 'thunderstorm', label: 'Thunderstorm', tag: 'CB' },
  { id: 'imc-storm', label: 'IMC Blind', tag: 'IFR' },
] as const;

export const SOLAR_MIN_DEG = -12;
export const SOLAR_MAX_DEG = 65;

export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPresetSpec[] = [
  { id: 'dawn', label: 'Dawn', sunElevation: 6, sunAzimuth: 95 },
  { id: 'midday', label: 'Midday', sunElevation: 52, sunAzimuth: 180 },
  { id: 'sunset', label: 'Sunset', sunElevation: 3, sunAzimuth: 263 },
  { id: 'dusk', label: 'Dusk', sunElevation: -3, sunAzimuth: 268 },
  { id: 'night', label: 'Night', sunElevation: SOLAR_MIN_DEG, sunAzimuth: 278 },
] as const;

export const SKY_CLEAR_STYLE: Readonly<WeatherStyle> = {
  cloudBase: 3200,
  cloudTop: 6800,
  coverageBias: -1.0,
  coverageScale: 0.0,
  densityMultiplier: 0.0,
  extinctionSigma: 1.2,
  overcastMix: 0.0,
  stormDarkening: 0.0,
  sunVisibility: 1.0,
  cirrusStrength: 0.0,
  aerialExtinction: 0.0000049,
  rainIntensity: 0.0,
  rainWetness: 0.0,
  windSpeedX: 10.0,
  windSpeedZ: -6.0,
  heroClearance: 1.0,
  sunIntensityScale: 1.06,
  hemiIntensityScale: 1.0,
  imcCoreStrength: 0.0,
};

export const WEATHER_STYLES: Record<WeatherPreset, Readonly<WeatherStyle>> = {
  'sky-clear': SKY_CLEAR_STYLE,
  'golden-cumulus': {
    cloudBase: 2800,
    cloudTop: 8400,
    coverageBias: 0.24,
    coverageScale: 0.92,
    densityMultiplier: 0.0235,
    extinctionSigma: 1.22,
    overcastMix: 0.02,
    stormDarkening: 0.0,
    sunVisibility: 1.0,
    cirrusStrength: 0.28,
    aerialExtinction: 0.0000105,
    rainIntensity: 0.0,
    rainWetness: 0.0,
    windSpeedX: 20.0,
    windSpeedZ: -14.0,
    heroClearance: 0.62,
    sunIntensityScale: 1.08,
    hemiIntensityScale: 0.96,
    imcCoreStrength: 0.0,
  },
  'clear-alpine': {
    cloudBase: 3200,
    cloudTop: 6800,
    coverageBias: -0.02,
    coverageScale: 0.6,
    densityMultiplier: 0.0186,
    extinctionSigma: 1.16,
    overcastMix: 0.0,
    stormDarkening: 0.0,
    sunVisibility: 1.0,
    cirrusStrength: 0.18,
    aerialExtinction: 0.0000068,
    rainIntensity: 0.0,
    rainWetness: 0.0,
    windSpeedX: 14.0,
    windSpeedZ: -9.0,
    heroClearance: 0.7,
    sunIntensityScale: 1.12,
    hemiIntensityScale: 1.02,
    imcCoreStrength: 0.0,
  },
  'overcast-rain': {
    cloudBase: 3320,
    cloudTop: 7150,
    coverageBias: 0.64,
    coverageScale: 0.94,
    densityMultiplier: 0.021,
    extinctionSigma: 1.2,
    overcastMix: 0.88,
    stormDarkening: 0.22,
    sunVisibility: 0.5,
    cirrusStrength: 0.08,
    aerialExtinction: 0.000016,
    rainIntensity: 0.74,
    rainWetness: 0.88,
    windSpeedX: 30.0,
    windSpeedZ: -20.0,
    heroClearance: 0.0,
    sunIntensityScale: 0.56,
    hemiIntensityScale: 0.94,
    imcCoreStrength: 0.0,
  },
  thunderstorm: {
    cloudBase: 2500,
    cloudTop: 15800,
    coverageBias: 0.12,
    coverageScale: 0.84,
    densityMultiplier: 0.023,
    extinctionSigma: 1.36,
    overcastMix: 0.1,
    stormDarkening: 0.58,
    sunVisibility: 0.94,
    cirrusStrength: 0.22,
    aerialExtinction: 0.00001,
    rainIntensity: 0.92,
    rainWetness: 1.0,
    windSpeedX: 42.0,
    windSpeedZ: -28.0,
    heroClearance: 0.68,
    sunIntensityScale: 0.9,
    hemiIntensityScale: 0.88,
    imcCoreStrength: 0.0,
  },
  'imc-storm': {
    cloudBase: 1400,
    cloudTop: 18500,
    coverageBias: 0.76,
    coverageScale: 0.98,
    densityMultiplier: 0.022,
    extinctionSigma: 1.58,
    overcastMix: 0.98,
    stormDarkening: 0.9,
    sunVisibility: 0.04,
    cirrusStrength: 0.0,
    aerialExtinction: 0.000055,
    rainIntensity: 1.0,
    rainWetness: 1.0,
    windSpeedX: 52.0,
    windSpeedZ: -34.0,
    heroClearance: 0.0,
    sunIntensityScale: 0.14,
    hemiIntensityScale: 0.36,
    imcCoreStrength: 1.0,
  },
};

export function isSkyClearWeather(weather: string): boolean {
  return weather === 'sky-clear';
}

export function resolveWeatherStyle(weather: string): Readonly<WeatherStyle> {
  if (weather === 'sky-clear') {
    return SKY_CLEAR_STYLE;
  }
  return Object.hasOwn(WEATHER_STYLES, weather)
    ? WEATHER_STYLES[weather as WeatherPreset]
    : WEATHER_STYLES['golden-cumulus'];
}
