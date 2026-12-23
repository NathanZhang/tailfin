import { createGlobalGeoTransform } from '@/world/geo-math';
import type { FlightSettings, TeleportLocationInput } from '@/contracts';
import { countryName } from './landmark-search';
import type { GlobalLocationResult } from './global-geocoder';
import type { GlobalLandmark } from './global-landmarks.catalog';

export function regionLabel(region: string) {
  return /^[A-Z]{2}$/.test(region) ? countryName(region) : region;
}

const HEIGHTS: Record<string, number> = {
  'mount-everest': 8849,
  'jungfrau-swiss-alps': 4158,
  'mount-fuji': 3776,
  matterhorn: 4478,
  'mount-gongga': 7556,
  'mont-blanc': 4809,
  'mount-kilimanjaro': 5895,
  'denali-alaska': 6190,
  'patagonia-fitz-roy': 3405,
  'machu-picchu': 2430,
  'nam-co': 4720,
  'lhasa-valley': 3650,
  'grand-canyon': 1350,
  'vinson-massif': 4892,
  'lijiang-snow-mountain': 5596,
};
const LENS: Record<
  string,
  readonly [fov: number, elevation: number, lat?: number, lon?: number, approach?: number]
> = {
  'yellowstone-spring': [4.1, 2225, 44.525075, -110.83818, 2330],
  'horseshoe-bend': [20, 1130, 36.87915, -111.51864, 3170],
  'crater-lake': [51, 1920],
  'yellowstone-canyon': [19, 2270, 44.7215, -110.49, 3730],
  'grand-teton': [25, 3400],
  'taipei-basin': [7.6, 257, 25.033668, 121.56481],
  'tokyo-skytree': [7.7, 340],
  'kuala-lumpur': [6.8, 274, 3.157919, 101.711791],
  'downtown-seattle': [4.3, 128, 47.620504, -122.349308],
  'toronto-waterfront': [9.8, 337],
  'chicago-shoreline': [13.9, 216, 41.887, -87.628],
  'willis-tower': [7.5, 387],
  'empire-state-building': [7.2, 214],
  'brooklyn-bridge': [6.7, 54],
  'thames-at-london': [4.3, 25, 51.505515, -0.075367, 3710],
  'taj-mahal': [3.7, 190, 27.17491, 78.04208, 1900],
  'marina-bay': [6.1, 101, 1.28421, 103.86076],
  'singapore-flyer': [3.9, 77],
  'pearl-doha': [21, 34, 25.3708, 51.5495],
  'two-ifc': [6.5, 210],

  'golden-gate-sf-bay': [15, 90, 37.820107, -122.47861],
  'paris-seine': [7, 167],
  'pyramids-of-giza': [10, 115, 29.9762, 31.1306],
  'burj-khalifa': [10, 417],
  'new-york-manhattan': [14, 200],
  'shanghai-lujiazui': [13, 218, 31.2384, 121.4991],
  'sydney-harbour': [8, 46, -33.85497, 151.21282],
  'victoria-harbour-hk': [21, 166],
};
const FLYBYS: Record<
  string,
  readonly [bearing: number, distance: number, fov: number, elevation: number]
> = {
  'lofoten-islands': [128, 9850, 32, 180],
  geirangerfjord: [286, 8690, 35, 290],
  'mount-everest': [150, 13540, 50.8, 5680],
  'paris-seine': [252, 9650, 12.1, 154],
  'pyramids-of-giza': [233, 7850, 13.6, 100],
  'new-york-manhattan': [57, 11820, 15.2, 220],
  'bora-bora': [147, 8150, 40, 126],
};
const DEG = Math.PI / 180;
export function approachPoint(lat: number, lon: number, heading: number, distance: number) {
  const az = (heading + 180) * DEG;
  const arc = distance / 6371008.8;
  const y = lat * DEG;
  const start = Math.asin(Math.sin(y) * Math.cos(arc) + Math.cos(y) * Math.sin(arc) * Math.cos(az));
  const x = Math.atan2(
    Math.sin(az) * Math.sin(arc) * Math.cos(y),
    Math.cos(arc) - Math.sin(y) * Math.sin(start),
  );
  return {
    lat: Math.max(-85, Math.min(85, start / DEG)),
    lon: ((lon + x / DEG + 540) % 360) - 180,
  };
}
export function overflight(
  place: GlobalLandmark | GlobalLocationResult,
  lens?: 6 | 7,
): TeleportLocationInput {
  const { id, name, region, icao, recommendedAltM, headingDeg, category } = place;
  const height = Object.hasOwn(HEIGHTS, id) ? HEIGHTS[id] : undefined;
  const lensEntry = Object.hasOwn(LENS, id) ? LENS[id] : undefined;
  const ground =
    height ??
    (category === 'alpine'
      ? recommendedAltM * 0.39
      : category === 'volcano'
        ? recommendedAltM * 0.3
        : 0);
  const flyby = lens === 7 && Object.hasOwn(FLYBYS, id) ? FLYBYS[id] : undefined;
  const distance =
    flyby?.[1] ??
    lensEntry?.[4] ??
    Math.min(15_300, Math.max(3850, 1.52 * (recommendedAltM - ground)));
  const bearing = flyby?.[0] ?? headingDeg;
  const start = approachPoint(place.lat, place.lon, bearing, distance);
  const [fov, elevation, lat = place.lat, lon = place.lon] = lensEntry ?? [
    category === 'heritage' ? 13 : 26,
    height,
  ];
  const origin = createGlobalGeoTransform(start.lat, start.lon);
  const goal = createGlobalGeoTransform(lat, lon);
  const dx = goal.normX0 - origin.normX0;
  const targetElevation = flyby?.[3] ?? elevation;
  const target = {
    x: (dx - Math.round(dx)) / origin.normPerMeter,
    z: (goal.normY0 - origin.normY0) / origin.normPerMeter,
    ...(targetElevation !== undefined && { elevation: targetElevation }),
    fov: flyby?.[2] ?? fov,
  };
  return {
    id,
    label: name,
    regionTag: [icao, regionLabel(region)].filter(Boolean).join(' · '),
    ...start,
    headingDeg: lens === 7 ? (bearing + 52) % 360 : headingDeg,
    recommendedAltM,
    frameDestination: true,
    target,
  };
}

const SUN_ANGLES: Record<string, readonly [elevation: number, azimuth: number]> = {
  'lofoten-islands': [20, 120],
  'mount-everest': [15.5, 230],
  'new-york-manhattan': [21, 252],
  'paris-seine': [26, 132],
  'pyramids-of-giza': [26, 194],
  'bora-bora': [34, 225],
  'yellowstone-spring': [46, 104],
  'horseshoe-bend': [36, 145],
  'golden-gate-sf-bay': [27, 136],
};

export function atlasConditions({
  id,
  target,
  headingDeg,
}: TeleportLocationInput): Pick<
  FlightSettings,
  'weather' | 'sunElevation' | 'sunAzimuth' | 'cloudCoverage'
> {
  const [sunElevation, sunAzimuth] = (id && Object.hasOwn(SUN_ANGLES, id) && SUN_ANGLES[id]) || [
    32,
    ((headingDeg ?? 40) + 113) % 360,
  ];
  const clear = (target?.fov ?? 26) < 24 || id === 'lofoten-islands' || id === 'horseshoe-bend';
  return {
    weather: clear ? 'sky-clear' : 'clear-alpine',
    sunElevation,
    sunAzimuth,
    cloudCoverage: clear ? 0.51 : 0.24,
  };
}
