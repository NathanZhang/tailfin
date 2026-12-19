import { LIGHT_CRUISE } from '@/config/flight-profiles';
import { computeThrottleForTas } from '@/simulation/propulsion';
import { CRUISE_ALTITUDE_METERS, CRUISE_ISA_OAT_C } from '@/config/constants';
import { GRAND_TOUR_WAYPOINTS, REAL_EARTH_REGIONS, REGION_SPAWNS } from '@/config/regions.catalog';
import {
  clamp,
  createInitialTelemetry,
  damp,
  DEG_TO_RAD,
  detectRegionAtPosition,
  getWeatherTurbulenceScale,
  headingDegFromYaw,
  sampleIsaAtmosphere,
  sampleTurbulence,
  selectNearestTourWaypoint,
  STD_BARO_INHG,
  waypointIndexForRegion,
  flightTimeStep,
  wrapAngleRad,
} from '@/simulation/flight-atmosphere';
import type { RealEarthLandRegionId, WeatherPreset } from '@/contracts';
import {
  clampCPU,
  classifyActiveRegion,
  createGeoTransform,
  evaluateArchipelagoMasks,
  fallbackGeoElevation,
  fbm3CPU,
  fractCPU,
  hash21CPU,
  localOffsetToTileFrac,
  mixCPU,
  REGION_TRANSFORMS,
  ridged3CPU,
  smoothstepCPU,
  tileToWorldBounds,
  vnoise2CPU,
  worldToTileFrac,
} from '@/world/geo-math';
import { EARTH_CIRCUMFERENCE_M, LAND_REGION_IDS } from '@/world/world-constants';
import { describe, expect, it } from 'vitest';

it('bounds time and heading for out-of-range director input', () => {
  expect(flightTimeStep(Number.NaN)).toBe(0);
  expect(flightTimeStep(0.4)).toBe(0.2);
  expect(flightTimeStep(-5)).toBe(0);
  expect(wrapAngleRad(Infinity)).toBe(0);
  expect(Math.abs(wrapAngleRad(1e20))).toBeLessThanOrEqual(Math.PI);
});

describe('Cirrus SR22T ISA atmosphere & flight math', () => {
  it('computes standard ISA sea-level and cruise-altitude density ratio and OAT', () => {
    const sea = sampleIsaAtmosphere(0);
    expect(sea.sigma).toBeCloseTo(1.0, 6);
    expect(sea.oatC).toBeCloseTo(15.0, 6);

    const fiveKm = sampleIsaAtmosphere(5000);
    expect(fiveKm.oatC).toBeCloseTo(-17.5, 6);
    expect(fiveKm.sigma).toBeGreaterThan(0.5);
    expect(fiveKm.sigma).toBeLessThan(0.7);

    const cruise = sampleIsaAtmosphere(CRUISE_ALTITUDE_METERS);
    expect(cruise.oatC).toBe(CRUISE_ISA_OAT_C);
    expect(cruise.sigma).toBeGreaterThan(0.2);
    expect(cruise.sigma).toBeLessThan(0.32);
  });

  it('is continuous across the 11 km tropopause, monotonic in density, and clamped at [0, 20000] m', () => {
    const below = sampleIsaAtmosphere(10_999.9);
    const at = sampleIsaAtmosphere(11_000);
    const above = sampleIsaAtmosphere(11_000.1);

    expect(below.sigma).toBeCloseTo(at.sigma, 4);
    expect(above.sigma).toBeCloseTo(at.sigma, 4);
    expect(at.oatC).toBeCloseTo(above.oatC, 6);
    expect(above.oatC).toBe(CRUISE_ISA_OAT_C);

    let prevSigma = Number.POSITIVE_INFINITY;
    for (let alt = 0; alt <= 20_000; alt += 1000) {
      const { sigma } = sampleIsaAtmosphere(alt);
      expect(sigma).toBeLessThan(prevSigma);
      expect(sigma).toBeGreaterThan(0);
      prevSigma = sigma;
    }

    expect(sampleIsaAtmosphere(-500)).toEqual(sampleIsaAtmosphere(0));
    expect(sampleIsaAtmosphere(30_000)).toEqual(sampleIsaAtmosphere(20_000));
  });

  it('wraps angles into [-PI, PI] while preserving trig equivalence', () => {
    const samples = [-10 * Math.PI, -3.5 * Math.PI, -Math.PI, 0, Math.PI, 3.7 * Math.PI, 42.123];
    for (const angle of samples) {
      const wrapped = wrapAngleRad(angle);
      expect(wrapped).toBeGreaterThanOrEqual(-Math.PI);
      expect(wrapped).toBeLessThanOrEqual(Math.PI);
      expect(Math.sin(wrapped)).toBeCloseTo(Math.sin(angle), 10);
      expect(Math.cos(wrapped)).toBeCloseTo(Math.cos(angle), 10);
    }
  });

  it('converts Three.js yaw to compass heading in [0, 360)', () => {
    expect(headingDegFromYaw(0)).toBeCloseTo(0, 6);
    expect(headingDegFromYaw(-90 * DEG_TO_RAD)).toBeCloseTo(90, 6);
    expect(headingDegFromYaw(Math.PI)).toBeCloseTo(180, 6);
    expect(headingDegFromYaw(90 * DEG_TO_RAD)).toBeCloseTo(270, 6);
    expect(headingDegFromYaw(-360 * DEG_TO_RAD)).toBeCloseTo(0, 6);
  });

  it('preserves frame-rate independence in exponential damping', () => {
    expect(damp(10, 50, 4, 0)).toBe(10);

    const oneStep = damp(0, 100, 3.2, 0.2);
    const twoSteps = damp(damp(0, 100, 3.2, 0.1), 100, 3.2, 0.1);
    expect(twoSteps).toBeCloseTo(oneStep, 10);

    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('computes monotonic bounded throttle and weather turbulence scales', () => {
    const low = computeThrottleForTas(LIGHT_CRUISE, LIGHT_CRUISE.minimumKt - 50);
    const min = computeThrottleForTas(LIGHT_CRUISE, LIGHT_CRUISE.minimumKt);
    const mid = computeThrottleForTas(LIGHT_CRUISE, LIGHT_CRUISE.cruiseKt);
    const max = computeThrottleForTas(LIGHT_CRUISE, LIGHT_CRUISE.maximumKt);
    const high = computeThrottleForTas(LIGHT_CRUISE, LIGHT_CRUISE.maximumKt + 100);

    expect(low).toBeGreaterThanOrEqual(0.24);
    expect(min).toBeLessThan(mid);
    expect(mid).toBeLessThan(max);
    expect(high).toBeLessThanOrEqual(1.0);

    const weatherOrder: readonly WeatherPreset[] = [
      'clear-alpine',
      'golden-cumulus',
      'overcast-rain',
      'thunderstorm',
      'imc-storm',
    ];
    for (let i = 1; i < weatherOrder.length; i += 1) {
      expect(getWeatherTurbulenceScale(weatherOrder[i]!)).toBeGreaterThan(
        getWeatherTurbulenceScale(weatherOrder[i - 1]!),
      );
    }

    for (let t = 0; t < 20; t += 0.37) {
      const sample = sampleTurbulence(t, 1.25);
      expect(sample).toBeGreaterThanOrEqual(-1.0);
      expect(sample).toBeLessThanOrEqual(1.0);
      expect(sampleTurbulence(t, 1.25)).toBe(sample);
    }
  });

  it('detects regions, ranks tour waypoints, and builds consistent initial telemetry', () => {
    for (const id of LAND_REGION_IDS) {
      const spec = REAL_EARTH_REGIONS[id];
      expect(detectRegionAtPosition(spec.worldCenter.x, spec.worldCenter.z)).toBe(id);
    }
    expect(detectRegionAtPosition(250_000, -250_000)).toBe('open-ocean');

    expect(waypointIndexForRegion('swiss-alps')).toBe(0);
    expect(waypointIndexForRegion('norwegian-fjords')).toBe(2);
    expect(waypointIndexForRegion('sf-bay')).toBe(4);
    expect(waypointIndexForRegion('open-ocean')).toBe(4);

    // Standing right on waypoint 0 (< 1800 m) excludes it so autopilot picks a different leg.
    const wp0 = GRAND_TOUR_WAYPOINTS[0]!;
    const nextIdx = selectNearestTourWaypoint(wp0.x, wp0.z, 0);
    expect(nextIdx).not.toBe(0);
    expect(nextIdx).toBeGreaterThanOrEqual(0);
    expect(nextIdx).toBeLessThan(GRAND_TOUR_WAYPOINTS.length);

    const telemetry = createInitialTelemetry('swiss-alps', 0.78);
    const { sigma, oatC } = sampleIsaAtmosphere(CRUISE_ALTITUDE_METERS);
    expect(telemetry.iasKt).toBeCloseTo(LIGHT_CRUISE.cruiseKt * Math.sqrt(sigma), 8);
    expect(telemetry.tasKt).toBe(LIGHT_CRUISE.cruiseKt);
    expect(telemetry.oatC).toBe(oatC);
    expect(telemetry.baroInHg).toBe(STD_BARO_INHG);
    expect(telemetry.posX).toBe(REGION_SPAWNS['swiss-alps'].x);
    expect(telemetry.posZ).toBe(REGION_SPAWNS['swiss-alps'].z);
  });
});

describe('Cirrus geographic & Web Mercator tile math', () => {
  it('computes Web Mercator origin and latitude-scaled meter-to-normalized factor', () => {
    const equator = createGeoTransform('eq', 'island', 0, 0, 0, 0);
    expect(equator.normX0).toBeCloseTo(0.5, 12);
    expect(equator.normY0).toBeCloseTo(0.5, 12);
    expect(equator.cosLat).toBeCloseTo(1.0, 12);
    expect(equator.normPerMeter).toBeCloseTo(1 / EARTH_CIRCUMFERENCE_M, 15);

    const highLat = createGeoTransform('north', 'norwegian-fjords', 0, 0, 60, 0);
    expect(highLat.cosLat).toBeCloseTo(0.5, 10);
    expect(highLat.normPerMeter).toBeCloseTo(equator.normPerMeter * 2, 14);
    expect(highLat.normY0).toBeLessThan(0.5);
  });

  it('round-trips worldToTileFrac and tileToWorldBounds across regions and zoom levels', () => {
    const zooms = [10, 12, 13];
    for (const id of LAND_REGION_IDS) {
      const geo = REGION_TRANSFORMS[id];
      for (const z of zooms) {
        const centerTile = worldToTileFrac(geo, geo.worldCenterX, geo.worldCenterZ, z);
        const tx = Math.floor(centerTile.tx);
        const ty = Math.floor(centerTile.ty);
        const bounds = tileToWorldBounds(geo, z, tx, ty);

        expect(bounds.maxX).toBeGreaterThan(bounds.minX);
        expect(bounds.maxZ).toBeGreaterThan(bounds.minZ);
        expect(geo.worldCenterX).toBeGreaterThanOrEqual(bounds.minX);
        expect(geo.worldCenterX).toBeLessThanOrEqual(bounds.maxX);
        expect(geo.worldCenterZ).toBeGreaterThanOrEqual(bounds.minZ);
        expect(geo.worldCenterZ).toBeLessThanOrEqual(bounds.maxZ);

        const tl = worldToTileFrac(geo, bounds.minX, bounds.minZ, z);
        const br = worldToTileFrac(geo, bounds.maxX, bounds.maxZ, z);
        expect(tl.tx).toBeCloseTo(tx, 8);
        expect(tl.ty).toBeCloseTo(ty, 8);
        expect(br.tx).toBeCloseTo(tx + 1, 8);
        expect(br.ty).toBeCloseTo(ty + 1, 8);
      }
    }
  });

  it('doubles tile coordinates and halves world tile extent for each +1 zoom level', () => {
    const geo = REGION_TRANSFORMS['swiss-alps'];
    const z10 = localOffsetToTileFrac(geo, 4200, -1800, 10);
    const z11 = localOffsetToTileFrac(geo, 4200, -1800, 11);
    expect(z11.tx).toBeCloseTo(z10.tx * 2, 10);
    expect(z11.ty).toBeCloseTo(z10.ty * 2, 10);

    const b10 = tileToWorldBounds(geo, 10, Math.floor(z10.tx), Math.floor(z10.ty));
    const b11 = tileToWorldBounds(geo, 11, Math.floor(z11.tx), Math.floor(z11.ty));
    expect(b10.maxX - b10.minX).toBeCloseTo((b11.maxX - b11.minX) * 2, 6);
    expect(b10.maxZ - b10.minZ).toBeCloseTo((b11.maxZ - b11.minZ) * 2, 6);
  });

  it('maintains bounded deterministic CPU noise and interpolation primitives', () => {
    expect(clampCPU(-2, 0, 1)).toBe(0);
    expect(clampCPU(5, 0, 1)).toBe(1);
    expect(fractCPU(3.25)).toBeCloseTo(0.25, 10);
    expect(fractCPU(-0.25)).toBeCloseTo(0.75, 10);
    expect(mixCPU(10, 20, 0.25)).toBeCloseTo(12.5, 10);
    expect(smoothstepCPU(2, 6, 1)).toBe(0);
    expect(smoothstepCPU(2, 6, 4)).toBeCloseTo(0.5, 10);
    expect(smoothstepCPU(2, 6, 8)).toBe(1);

    for (let i = -3; i <= 3; i += 1) {
      const h = hash21CPU(i * 19, i * -31);
      const vn = vnoise2CPU(i * 1.7, i * -2.3);
      const fb = fbm3CPU(i * 0.6, i * 1.1);
      const rg = ridged3CPU(i * 0.6, i * 1.1);

      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(vn).toBeGreaterThanOrEqual(0);
      expect(vn).toBeLessThanOrEqual(1);
      expect(fb).toBeGreaterThanOrEqual(0);
      expect(fb).toBeLessThanOrEqual(1);
      expect(rg).toBeGreaterThanOrEqual(0);
      expect(rg).toBeLessThanOrEqual(1);
    }

    // hash21CPU wraps integer cell coordinates with period 512.
    expect(hash21CPU(17, 42)).toBeCloseTo(hash21CPU(17 + 512, 42 - 512), 12);
  });

  it('classifies archipelago region masks and produces finite fallback elevations', () => {
    for (const id of LAND_REGION_IDS) {
      const center = REAL_EARTH_REGIONS[id].worldCenter;
      const masks = evaluateArchipelagoMasks(center.x, center.z);
      expect(classifyActiveRegion(masks)).toBe(id);
    }

    const oceanMasks = evaluateArchipelagoMasks(-150_000, 150_000);
    expect(classifyActiveRegion(oceanMasks)).toBe('open-ocean');

    const kinds: readonly RealEarthLandRegionId[] = LAND_REGION_IDS;
    for (const id of kinds) {
      const geo = REGION_TRANSFORMS[id];
      const elev = fallbackGeoElevation(geo, geo.worldCenterX, geo.worldCenterZ);
      expect(Number.isFinite(elev)).toBe(true);
    }

    const alpsGeo = REGION_TRANSFORMS['swiss-alps'];
    const alpsElev = fallbackGeoElevation(alpsGeo, alpsGeo.worldCenterX, alpsGeo.worldCenterZ);
    expect(alpsElev).toBeGreaterThan(560);

    const atollGeo = createGeoTransform('atoll-1', 'atoll', 0, 0, -16.5, -151.7);
    expect(fallbackGeoElevation(atollGeo, 1600, 0)).toBeCloseTo(12.4, 6);
  });
});
