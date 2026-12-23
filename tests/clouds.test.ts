import { createCloudHistory } from '@/atmosphere/clouds/cloud-history';
import { advectCloudSample, BILLOW_SPAN, setCloudMotion } from '@/atmosphere/clouds/cloud-motion';
import { Matrix4, PerspectiveCamera, Vector2, Vector3 } from 'three/webgpu';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createAtmosphereUniforms,
  sampleCloudDensityOnCpu,
  moveWeatherFrame,
  MAX_CLOUD_RESOLVE_EDGE,
  WEATHER_TEX_SIZE,
} from '@/atmosphere/atmosphere-uniforms';
import {
  createCloudDetail3DTexture,
  createCloudNoise3DTexture,
  createWeatherMapTexture,
} from '@/atmosphere/clouds/cloud-noise';
import { cloudResolveSize } from '@/atmosphere/clouds/cloud-raymarch-pass';
import { createCloudWindow } from '@/atmosphere/clouds/cloud-window';
import {
  createCloudSamplingTexture,
  setCloudSampling,
  setCloudSubpixel,
} from '@/atmosphere/clouds/cloud-sampling';
import { createSkyPalette } from '@/atmosphere/sky-shader';
import { WEATHER_STYLES } from '@/config/weather.presets';
import type { WeatherPreset } from '@/contracts';

const weatherMap = createWeatherMapTexture();
const noise = createCloudNoise3DTexture();
const detail = createCloudDetail3DTexture();
afterAll(() => {
  weatherMap.texture.dispose();
  noise.dispose();
  detail.dispose();
});

function createProbe(weather: WeatherPreset) {
  const uniforms = createAtmosphereUniforms({
    sunDirection: new Vector3(0, 1, 0),
    palette: createSkyPalette(),
    initStyle: WEATHER_STYLES[weather],
    initCoverage: 0.58,
    initWeather: weather,
    initCloudsActive: weather !== 'sky-clear',
    initCamMode: 'chase',
    initSpawnX: 0,
    initSpawnZ: 0,
    initAltMeters: 12_000,
    weatherTexture: weatherMap.texture,
    noise3DTexture: noise,
    detail3DTexture: detail,
  });
  return {
    uniforms,
    sample: (x: number, y: number, z: number) =>
      sampleCloudDensityOnCpu(uniforms, weatherMap, x, y, z),
  };
}

describe('Cirrus cloud sampling', () => {
  it('covers odd-width rows in two complementary draws at high resolution', () => {
    const { uniforms: u } = createProbe('golden-cumulus');
    u.uHistoryValid.value = 1;
    const width = 1691;
    const columns = new Uint8Array(width);
    const jitter: Vector2[] = [];
    for (const frame of [4094, 4095]) {
      u.uTemporalJitter.value = frame;
      const count = setCloudSampling(u, width, 951, false);
      expect(count).toBe(846);
      const { x: stride, y: phase } = u.uCloudStridePhase.value;
      for (let i = 0; i < count; i++) {
        const column = i * stride + phase;
        if (column < width) columns[column] = columns[column]! + 1;
      }
      jitter.push(u.uCloudSubpixel.value.clone());
    }
    expect(jitter[0]).toEqual(jitter[1]);
    expect(columns.every((n) => n === 1)).toBe(true);
    u.uTemporalJitter.value = 0;
    setCloudSampling(u, width, 951, false);
    expect(u.uCloudStridePhase.value.toArray()).toEqual([2, 0]);
    expect(u.uCloudSubpixel.value).not.toEqual(jitter[0]);
  });

  it('traces every column at small sizes, on cuts, in fast turns, during flashes and in fog', () => {
    const { uniforms: u } = createProbe('golden-cumulus');
    const full = () => {
      expect(setCloudSampling(u, 1800, 1000, false)).toBe(1800);
      expect(u.uCloudStridePhase.value.toArray()).toEqual([1, 0]);
    };
    full();
    u.uHistoryValid.value = 1;
    expect(setCloudSampling(u, 1280, 720, false)).toBe(1280);
    for (const uniform of [u.uMotionFactor, u.uLightningIntensity, u.uLocalInCloud]) {
      expect(setCloudSampling(u, 1800, 1000, false)).toBe(900);
      uniform.value = 0.8;
      full();
      uniform.value = 0;
    }
    expect(setCloudSampling(u, 1800, 1000, true)).toBe(1800);
    expect(u.uCloudSubpixel.value.lengthSq()).toBe(0);
  });

  it('spreads each sampling phase evenly over a periodic blue-noise tile', () => {
    const ranks = createCloudSamplingTexture();
    const { data, width, height } = ranks.image;
    if (!data) throw new Error('Missing cloud noise samples');
    for (let c = 0; c < 4; c++) {
      const count = Array<number>(256).fill(0);
      let neighbors = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const at = (a: number, b: number) => data[((b % height) * width + (a % width)) * 4 + c]!;
          const rank = at(x, y);
          count[rank] = count[rank]! + 1;
          if (rank < 32 && (at(x + 1, y) < 32 || at(x, y + 1) < 32)) neighbors++;
        }
      expect(count.every((n) => n === (width * height) / 256)).toBe(true);
      expect(neighbors).toBeLessThan(width * height * 0.002);
    }
    ranks.dispose();
  });

  it('centres temporal subpixel samples and bounds the full-resolution history', () => {
    const point = new Vector2(),
      centre = new Vector2();
    const x = new Set<number>();
    const y = new Set<number>();
    for (let frame = 0; frame < 8; frame++) {
      setCloudSubpixel(point, frame);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.5);
      x.add(point.x);
      y.add(point.y);
      centre.add(point);
    }
    expect(centre.lengthSq()).toBe(0);
    expect([x.size, y.size]).toEqual([8, 8]);
    expect(cloudResolveSize(1920, 1080)).toEqual([1920, 1080]);
    expect(cloudResolveSize(0, 0)).toEqual([1, 1]);
    expect(cloudResolveSize(2160, 3840)).toEqual([
      Math.round((MAX_CLOUD_RESOLVE_EDGE * 9) / 16),
      MAX_CLOUD_RESOLVE_EDGE,
    ]);
  });
});

describe('Cirrus cloud contact', () => {
  it('preserves a drifting cloud bank through a world origin shift', () => {
    const { sample, uniforms } = createProbe('golden-cumulus');
    setCloudMotion(uniforms, WEATHER_STYLES['golden-cumulus'], 57);
    const wind = uniforms.uWindOffset.value;
    moveWeatherFrame(wind, 1730, -1205);
    const column = (dx: number, dz: number) =>
      Array.from({ length: 128 }, (_, k) =>
        sample(31100 - dx + 314 * k, 5460 + (k % 8) * 220, -17020 - dz - k * 43),
      );
    const before = column(0, 0);
    expect(before.some((v) => v > 0.05)).toBe(true);
    moveWeatherFrame(wind, 31000, -17000);
    column(31000, -17000).forEach((v, k) => expect(v).toBeCloseTo(before[k]!, 6));
  });

  it('keeps a broken cumulus deck and a continuous rain layer at the same coverage setting', () => {
    const cover = (weather: WeatherPreset) => {
      const { sample } = createProbe(weather);
      const { cloudBase, cloudTop } = WEATHER_STYLES[weather];
      let occupied = 0;
      let columns = 0;
      for (let x = -64_000; x < 64_000; x += 4000) {
        for (let z = -64_000; z < 64_000; z += 4000) {
          columns++;
          for (let i = 0; i < 10; i++) {
            const y = cloudBase + ((cloudTop - cloudBase) * (i + 0.5)) / 10;
            if (sample(x, y, z) > 0.1) {
              occupied++;
              break;
            }
          }
        }
      }
      return occupied / columns;
    };
    const cumulus = cover('golden-cumulus');
    expect(cumulus).toBeGreaterThan(0.08);
    expect(cumulus).toBeLessThan(0.6);
    expect(cover('overcast-rain')).toBeGreaterThan(0.8);
    expect(cover('sky-clear')).toBe(0);
  });

  it('keeps cloud contact continuous as wind carries the weather map across texel boundaries', () => {
    const { uniforms, sample } = createProbe('overcast-rain');
    const coarseSteps = WEATHER_TEX_SIZE * 8;
    const coarseStep = 1 / coarseSteps;
    let peakIndex = 1;
    let peakJump = 0;
    let partialContacts = 0;
    uniforms.uWindOffset.value.x = 0;
    let previous = sample(0, 6800, 0);
    for (let i = 1; i <= coarseSteps; i++) {
      uniforms.uWindOffset.value.x = i * coarseStep;
      const current = sample(0, 6800, 0);
      if (current > 0 && current < 1) partialContacts++;
      const jump = Math.abs(current - previous);
      if (jump > peakJump) {
        peakJump = jump;
        peakIndex = i;
      }
      previous = current;
    }
    expect(partialContacts).toBeGreaterThan(0);

    const fineSteps = 128;
    const startX = (peakIndex - 1) * coarseStep;
    const fineStep = coarseStep / fineSteps;
    let microMaxJump = 0;
    uniforms.uWindOffset.value.x = startX;
    previous = sample(0, 6800, 0);
    for (let i = 1; i <= fineSteps; i++) {
      uniforms.uWindOffset.value.x = startX + i * fineStep;
      const current = sample(0, 6800, 0);
      microMaxJump = Math.max(microMaxJump, Math.abs(current - previous));
      previous = current;
    }
    expect(microMaxJump).toBeLessThan(0.01);
  });

  it('clears contact outside the layer or when clouds are disabled, including forced IMC', () => {
    const { sample } = createProbe('thunderstorm');
    expect(sample(0, 0, 0)).toBe(0);
    expect(sample(-28_000, 17_000, 20_000)).toBe(0);
    const imc = createProbe('imc-storm');
    expect(imc.sample(0, 12_000, 0)).toBeGreaterThan(0.9);
    imc.uniforms.uCloudsEnabled.value = 0;
    expect(imc.sample(0, 12_000, 0)).toBe(0);
  });
});

describe('Rolling weather cache', () => {
  it.each([
    [256, 160],
    [208, 1200],
  ])('keeps shared voxels aligned on both grids at side %i', (side, spacing) => {
    const grid = createCloudWindow(side, spacing);
    const sun = new Vector3(0.7, 0.7, 0);
    const span = spacing * side;
    const step = 16 * spacing;
    const address = (x: number) => {
      const uv = (x - grid.origin.x) / span + 0.5;
      return Math.floor((uv - Math.floor(uv)) * side);
    };
    expect(grid.move(-span, 0, false, false, sun, 6000)).toBe(true);
    expect(grid.keepField.lengthSq()).toBe(0);
    const overlap = -span + 42.5 * spacing;
    const first = address(overlap);
    expect(grid.move(-span + 1, 0, false, false, sun, 6000)).toBe(false);
    expect(grid.move(-span + step, -step, false, false, sun, 6000)).toBe(true);
    expect(address(overlap)).toBe(first);
    expect((grid.wrap.x * side) / 4).toBeCloseTo(Math.round((grid.wrap.x * side) / 4));
    expect(grid.keepField.z).toBeCloseTo(1 - step / span);
    expect(grid.keepField.y).toBeCloseTo(step / span);
    expect(grid.keepLight.z).toBeLessThan(grid.keepField.z - 6000 / span);
    expect(grid.move(-span + step, -step, false, true, sun, 6000)).toBe(false);
    expect(grid.keepLight.lengthSq()).toBe(0);
    expect(grid.move(span, 0, false, false, sun, 6000)).toBe(true);
    expect(grid.keepField.lengthSq()).toBe(0);
    expect(grid.move(span, 0, true, false, sun, 6000)).toBe(true);
    expect(grid.keepField.lengthSq() + grid.keepLight.lengthSq()).toBe(0);
  });
});

describe('Cloud evolution', () => {
  it('keeps cloud contact stable over a flyby but evolves over longer intervals without wind', () => {
    const style = WEATHER_STYLES['golden-cumulus'];
    const { sample, uniforms } = createProbe('golden-cumulus');
    const column = (t: number) => {
      setCloudMotion(uniforms, style, t);
      return Array.from({ length: 256 }, (_, i) =>
        sample(i * 412, 4200 + (i % 5) * 250, 2740 - i * 140),
      );
    };
    const initial = column(0);
    const change = (v: number, i: number) => Math.abs(v - initial[i]!);
    expect(Math.max(...column(10).map(change))).toBeLessThan(0.1);
    const rising = column(90);
    expect(Math.max(...rising.map(change))).toBeGreaterThan(0.1);
    expect(column(90)).toEqual(rising);
    expect(column(0)).toEqual(initial);
    expect(uniforms.uWindOffset.value.lengthSq()).toBe(0);
  });

  it('preserves small cumulus features over a ten-second flyby', () => {
    const { uniforms } = createProbe('golden-cumulus');
    const style = WEATHER_STYLES['golden-cumulus'];
    setCloudMotion(uniforms, style, 10);
    const flow = uniforms.uCloudFlow.value;
    const eddy = uniforms.uCloudEddy.value;
    const drift = Math.hypot(eddy.x, eddy.y, eddy.z) * BILLOW_SPAN;
    expect(drift).toBeGreaterThan(0);
    expect(drift).toBeLessThan(10);
    expect(Math.hypot(flow.x, flow.z)).toBeLessThan(15);
    expect(Math.abs(flow.y) + Math.abs(flow.w)).toBeLessThan(25);
  });

  it('anchors the base and shears the top while allowing stronger updrafts in towers than rain sheets', () => {
    const { uniforms } = createProbe('thunderstorm');
    const lift = (weather: WeatherPreset) => {
      const style = WEATHER_STYLES[weather];
      setCloudMotion(uniforms, style, 18);
      const flow = uniforms.uCloudFlow.value;
      const { cloudBase: base, cloudTop: top } = style;
      expect(advectCloudSample(42, base, 3, 0, flow)).toEqual([42, base, 3]);
      const cap = advectCloudSample(42, top, 3, 1, flow);
      expect(cap[1]).toBe(top);
      expect(Math.abs(cap[0] - 42)).toBeGreaterThan(10);
      const mid = (top + base) / 2;
      return Math.max(
        ...Array.from(
          { length: 20 },
          (_, i) => mid - advectCloudSample(943 * i, mid, 751 * i, 0.5, flow)[1],
        ),
      );
    };
    const cumulus = lift('golden-cumulus');
    expect(cumulus).toBeGreaterThan(lift('overcast-rain'));
    expect(lift('thunderstorm')).toBeGreaterThan(cumulus);
  });

  it('keeps the contact sensor continuous across a texture repeat', () => {
    const style = WEATHER_STYLES['golden-cumulus'];
    const { sample, uniforms } = createProbe('golden-cumulus');
    setCloudMotion(uniforms, style, 1);
    const wrap = 1 / uniforms.uCloudEddy.value.x;
    expect(wrap).toBeGreaterThan(0);
    const sampleAt = (time: number) => {
      setCloudMotion(uniforms, style, time);
      return Array.from({ length: 256 }, (_, i) => sample(287 * i, 3910, -773 * i));
    };
    const a = sampleAt(wrap - 0.0001);
    expect(uniforms.uCloudEddy.value.x).toBeGreaterThan(0.99);
    const b = sampleAt(wrap + 0.0001);
    expect(uniforms.uCloudEddy.value.x).toBeLessThan(0.01);
    expect(a.some((v) => v > 0 && v < 1)).toBe(true);
    expect(Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))).toBeLessThan(0.001);
  });
});

describe('Cloud reprojection', () => {
  it('compensates accumulated deformation once per draw and discards it on a camera cut', () => {
    const history = createCloudHistory();
    const camera = new PerspectiveCamera();
    const { uniforms } = createProbe('golden-cumulus');
    const flow = uniforms.uCloudFlow.value;
    const advance = (t: number) => setCloudMotion(uniforms, WEATHER_STYLES['golden-cumulus'], t);
    advance(7);
    const previous = flow.clone();
    expect(history.begin(camera, flow).flow.lengthSq()).toBe(0);
    advance(7.01);
    advance(7.02);
    expect(history.begin(camera, flow).flow.equals(flow.clone().sub(previous))).toBe(true);
    expect(history.begin(camera, flow).flow.lengthSq()).toBe(0);
    history.reset();
    advance(43);
    expect(history.begin(camera, flow).flow.lengthSq()).toBe(0);
  });
  it('consumes wind and camera motion exactly once, including a second draw at the same instant', () => {
    const history = createCloudHistory();
    const camera = new PerspectiveCamera(48, 16 / 9, 0.15, 360000);
    camera.updateMatrixWorld();
    expect(history.begin(camera).valid).toBe(false);
    const initial = new Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    camera.position.set(4, 1, -5);
    camera.rotateZ(0.05);
    camera.updateMatrixWorld();
    history.advect(1, 2);
    history.advect(2, 3);
    const move = history.begin(camera);
    expect(move.previous.equals(initial)).toBe(true);
    expect(move.wind.toArray()).toEqual([3, 5]);
    expect(move.motion).toBeGreaterThan(0);
    const phase = move.sample;
    const capture = history.begin(camera);
    expect(capture.sample).not.toBe(phase);
    expect(capture.valid).toBe(true);
    expect(capture.motion).toBeCloseTo(0, 5);
    expect(capture.wind.length()).toBe(0);
    expect(
      capture.previous.equals(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      ),
    ).toBe(true);
  });
  it('preserves the projection across a floating origin shift but drops history at a cut', () => {
    const camera = new PerspectiveCamera();
    const history = createCloudHistory();
    camera.position.x = 31000;
    camera.updateMatrixWorld();
    history.begin(camera);
    history.rebase(31000, 0);
    camera.position.x = 0;
    camera.updateMatrixWorld();
    const shift = history.begin(camera);
    expect(shift.valid).toBe(true);
    expect(shift.previous.elements[12]).toBeCloseTo(0, 6);
    camera.rotateZ(1);
    camera.updateMatrixWorld();
    expect(history.begin(camera).valid).toBe(false);
    expect(history.begin(camera).valid).toBe(true);
    history.reset();
    expect(history.begin(camera).valid).toBe(false);
    expect(history.begin(camera).sample).toBe(2);
  });
});
