import { WORLD_ATLAS_BOUNDS } from '@/config/regions.catalog';
import type { RealEarthLandRegionId } from '@/contracts';

export const EARTH_CIRCUMFERENCE_M = 40_075_016.685_578_49;
export const METERS_PER_LAT_DEG = EARTH_CIRCUMFERENCE_M / 360.0;
export const DEG2RAD = Math.PI / 180;
export const TILE_PX = 256;

export const DEFAULT_ORIGIN_LAT = 46.58;
export const DEFAULT_ORIGIN_LON = 7.98;
export const MAX_WEB_MERCATOR_LAT = 85.051_128_78;
export const POLAR_FALLBACK_LAT = 85.05;
export const ORIGIN_REBASE_THRESHOLD_M = 30_000;

export const TERRARIUM_DEM_URL = (z: number, x: number, y: number): string =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export const TERRARIUM_ALT_URL = (z: number, x: number, y: number): string =>
  `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`;

export const imageryZoom = (latitude: number, zoom: number) =>
  latitude < -60 ? Math.min(13, zoom) : zoom;

export const ESRI_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`;

export const EOX_FALLBACK_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`;

export const BASE_DEM_SIZE = 1024;
export const BASE_COLOR_SIZE = 2048;
export const FAR_WINDOW_METERS = 220_000;
export const FAR_FORWARD_BIAS_M = 0;
export const FAR_RECENTER_THRESHOLD_M = 24_000;
export const FAR_SNAP_METERS = 6_000;
export const FAR_DEM_ROWS_PER_STEP = 96;
export const FAR_ZOOM = 10;
export const FAR_PRIORITY_RADIUS_M = 75_000;

export const MID_DEM_SIZE = 1024;
export const MID_COLOR_SIZE = 4096;
export const MID_WINDOW_METERS = 64_000;
export const MID_FORWARD_BIAS_M = 9_000;
export const MID_RECENTER_THRESHOLD_M = 6_000;
export const MID_SNAP_METERS = 1_500;
export const MID_DEM_ROWS_PER_STEP = 96;
export const MID_ZOOM = 12;
export const MID_COLOR_ZOOM = 13;

export const DETAIL_DEM_SIZE = 1536;
export const DETAIL_COLOR_SIZE = 4096;
export const DETAIL_WINDOW_HIGH_M = 28_000;
export const DETAIL_WINDOW_LOW_M = 14_000;
export const DETAIL_WINDOW_METERS = DETAIL_WINDOW_HIGH_M;
export const DETAIL_WINDOW_CLOSE_M = 9_200;
export const DETAIL_ALTITUDE_SWITCH_M = 6_500;
export const DETAIL_CLOSE_ALTITUDE_M = 4_500;
export const DETAIL_DEM_ZOOM = 13;
export const DETAIL_COLOR_ZOOM_HIGH = 14;
export const DETAIL_COLOR_ZOOM_LOW = 15;
export const DETAIL_COLOR_ZOOM_CLOSE = 16;
export const DETAIL_FORWARD_BIAS_HIGH_M = 11_000;
export const DETAIL_FORWARD_BIAS_LOW_M = 6_000;
export const DETAIL_FORWARD_BIAS_CLOSE_M = 4_200;
export const DETAIL_RECENTER_HIGH_M = 3_500;
export const DETAIL_RECENTER_LOW_M = 1_900;
export const DETAIL_RECENTER_CLOSE_M = 1_300;
export const DETAIL_SNAP_METERS = 500;
export const DETAIL_DEM_ROWS_PER_STEP = 96;

export const ARCHIPELAGO_MASK_SIZE = 512;
export const ISLAND_GRID_CELL_M = 19_000;

export const MAX_CONCURRENT_REQUESTS = 24;
export const DEM_CACHE_MAX_ENTRIES = 896;
export const COLOR_CACHE_MAX_ENTRIES = 1_600;
export const BASE_FETCH_TIMEOUT_MS = 6_000;
export const DETAIL_FETCH_TIMEOUT_MS = 6_500;
export const READY_RACE_TIMEOUT_MS = 2_400;

export const CLIPMAP_NUM_RINGS = 8;
export const CLIPMAP_HALF_CELLS = 108;
export const CLIPMAP_HOLE_HALF = CLIPMAP_HALF_CELLS / 2;
export const CLIPMAP_BASE_CELL = 11.5;
export const CLIPMAP_FORWARD_BIAS_M = 720;

export const OCEAN_RADIUS = Math.max(WORLD_ATLAS_BOUNDS.oceanRadiusMeters, 325_000);
export const OPEN_OCEAN_BED_Y = -46.0;

export const LAND_REGION_IDS: readonly RealEarthLandRegionId[] = [
  'swiss-alps',
  'norwegian-fjords',
  'sf-bay',
];
