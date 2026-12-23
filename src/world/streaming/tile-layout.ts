import type { GeoTransform } from '../geo-math';
import {
  DETAIL_ALTITUDE_SWITCH_M,
  DETAIL_CLOSE_ALTITUDE_M,
  DETAIL_COLOR_ZOOM_CLOSE,
  DETAIL_COLOR_ZOOM_HIGH,
  DETAIL_COLOR_ZOOM_LOW,
  DETAIL_DEM_ZOOM,
  DETAIL_FORWARD_BIAS_CLOSE_M,
  DETAIL_FORWARD_BIAS_HIGH_M,
  DETAIL_FORWARD_BIAS_LOW_M,
  DETAIL_RECENTER_CLOSE_M,
  DETAIL_RECENTER_HIGH_M,
  DETAIL_RECENTER_LOW_M,
  DETAIL_WINDOW_CLOSE_M,
  DETAIL_WINDOW_HIGH_M,
  DETAIL_WINDOW_LOW_M,
  FAR_WINDOW_METERS,
  FAR_ZOOM,
  imageryZoom,
  MID_COLOR_ZOOM,
  MID_WINDOW_METERS,
  MID_ZOOM,
} from '../world-constants';

const CLOSE = {
  window: DETAIL_WINDOW_CLOSE_M,
  bias: DETAIL_FORWARD_BIAS_CLOSE_M,
  recenter: DETAIL_RECENTER_CLOSE_M,
  zoom: DETAIL_COLOR_ZOOM_CLOSE,
} as const;
const LOW = {
  window: DETAIL_WINDOW_LOW_M,
  bias: DETAIL_FORWARD_BIAS_LOW_M,
  recenter: DETAIL_RECENTER_LOW_M,
  zoom: DETAIL_COLOR_ZOOM_LOW,
} as const;
const HIGH = {
  window: DETAIL_WINDOW_HIGH_M,
  bias: DETAIL_FORWARD_BIAS_HIGH_M,
  recenter: DETAIL_RECENTER_HIGH_M,
  zoom: DETAIL_COLOR_ZOOM_HIGH,
} as const;

const MACRO = { window: 920, bias: 0, recenter: 128, zoom: 19 } as const;
const TELEPHOTO = { window: 1_860, bias: 0, recenter: 260, zoom: 18 } as const;
const PORTRAIT = { window: 3_850, bias: 0, recenter: 510, zoom: 17 } as const;
const ESTABLISHING = { window: 6_650, bias: 0, recenter: 835, zoom: 17 } as const;

export interface SurveyFootprint {
  x: number;
  z: number;
  width: number;
}
export interface DetailProfile {
  readonly window: number;
  readonly bias: number;
  readonly recenter: number;
  readonly zoom: number;
}

export function takeProfile(spanMeters: number): DetailProfile {
  if (!Number.isFinite(spanMeters) || spanMeters < MACRO.window || spanMeters > HIGH.window)
    throw new RangeError('Capture span must be between 920 and 28000 metres');
  return { window: spanMeters, bias: 0, recenter: spanMeters / 4, zoom: MACRO.zoom };
}

export function detailProfile(altitude: number, frameWidth = Infinity): DetailProfile {
  if (frameWidth <= 520) return MACRO;
  if (frameWidth <= 1_070) return TELEPHOTO;
  if (frameWidth <= 2_120) return PORTRAIT;
  if (frameWidth <= 3_970) return ESTABLISHING;
  return altitude <= DETAIL_CLOSE_ALTITUDE_M
    ? CLOSE
    : altitude <= DETAIL_ALTITUDE_SWITCH_M
      ? LOW
      : HIGH;
}

export function tileLayout(geo: GeoTransform, profile: DetailProfile) {
  const fit = (span: number, tileCount: number, ceiling: number) =>
    Math.min(ceiling, Math.floor(Math.log2(tileCount / (span * geo.normPerMeter))));
  const far = fit(FAR_WINDOW_METERS, 12, FAR_ZOOM);
  const mid = fit(MID_WINDOW_METERS, 10.5, MID_ZOOM);
  const midColor = Math.min(mid + 1, MID_COLOR_ZOOM);
  const detail = fit(profile.window, 11, DETAIL_DEM_ZOOM);
  const detailColor = imageryZoom(geo.latDeg, fit(profile.window, 22, profile.zoom));
  const farDem = [far, far - 1];
  const farColors = [far - 1, far];
  const midColors = [...farColors, mid, midColor];
  const detailColors = midColors.slice();
  for (let z = midColor + 1; z <= detailColor; z++) detailColors.push(z);
  return {
    far,
    mid,
    midColor,
    detail,
    detailColor,
    farDem,
    farColors,
    midDem: [mid, ...farDem],
    midColors,
    detailDem: [detail, mid, ...farDem],
    detailColors,
  };
}

export type TileLayout = ReturnType<typeof tileLayout>;
