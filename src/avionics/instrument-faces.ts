import * as THREE from 'three/webgpu';
import { getRadioStation } from '@/config/radio.catalog';
import type { FlightTelemetry } from '@/contracts';
import { drawHorizonBackground, panelScaleY } from './attitude';
import { DEG_TO_RAD, pad3, type ActiveNavSolution } from './canvas-primitives';

const WIDTH = 512;
const HEIGHT = 256;
type Region = readonly [x: number, y: number, width: number, height: number];
const ATTITUDE: Region = [2, 2, 140, 59];
const STANDBY_WIDTH = 0.061;
const STANDBY_HEIGHT = 0.026;
const AIR_DATA: Region = [2, 66, 140, 59];
const COMPASS: Region = [148, 2, 112, 48];
const COM: Region = [268, 2, 118, 130];
const NAV: Region = [392, 2, 118, 130];
const AP_LAMP: Region = [155, 72, 32, 7];
const ALT_LAMP: Region = [155, 95, 32, 7];
const NAV_LAMP: Region = [200, 72, 32, 7];
const HDG_LAMP: Region = [200, 95, 32, 7];
const LAMPS: Record<string, Region> = {
  HDG: HDG_LAMP,
  AP: AP_LAMP,
  NAV: NAV_LAMP,
  YD: AP_LAMP,
  ALT: ALT_LAMP,
};

function drawStandby(ctx: CanvasRenderingContext2D, t: FlightTelemetry): void {
  const [x, y, w, h] = ATTITUDE;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.save();
  ctx.scale(1, panelScaleY(STANDBY_WIDTH, STANDBY_HEIGHT, w, h));
  ctx.rotate(-t.rollDeg * DEG_TO_RAD);
  drawHorizonBackground(ctx, t.pitchDeg * 1.55, 86, '#2169af', '#714125');
  ctx.fillStyle = '#e8f6ff';
  ctx.fillRect(-86, -1, 172, 2);
  for (const i of [-2, -1, 1, 2]) ctx.fillRect(-14, i * 15.5, 28, 1.8);
  ctx.restore();
  ctx.fillStyle = '#ffd53a';
  ctx.fillRect(-43, -2, 25, 4);
  ctx.fillRect(18, -2, 25, 4);
  ctx.fillRect(-3, -3, 6, 6);
  ctx.restore();

  ctx.fillStyle = '#d9ecf8';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('IAS', 32, 79);
  ctx.fillText('ALT', 99, 79);
  ctx.fillStyle = '#f7f9ff';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(String(Math.round(t.iasKt)), 32, 106);
  ctx.fillText(String(Math.round(t.altFt / 10) * 10), 99, 106, 73);
}

function drawCompass(ctx: CanvasRenderingContext2D, heading: number): void {
  const [x, y, w, h] = COMPASS;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w / 2, y + h / 2);
  const first = Math.floor(heading / 5) * 5;
  ctx.font = 'bold 19px sans-serif';
  ctx.fillStyle = '#dedbcf';
  for (let tick = first - 40; tick <= first + 40; tick += 5) {
    const dx = (tick - heading) * 2;
    const degrees = (tick + 360) % 360;
    ctx.fillRect(dx - 1, 12, 2, degrees % 10 === 0 ? 11 : 6);
    if (degrees % 30 === 0) {
      const label = ['N', 'E', 'S', 'W'][degrees / 90] ?? String(degrees / 10);
      ctx.fillText(label, dx, -4);
    }
  }
  ctx.fillStyle = '#f79b63';
  ctx.fillRect(-1, -24, 2, 10);
  ctx.restore();
}

function drawController(ctx: CanvasRenderingContext2D, rect: Region, rows: readonly string[]) {
  const [x, y, w] = rect;
  ctx.fillStyle = '#24354e';
  ctx.fillRect(x, y, w, 23);
  ctx.font = 'bold 14px sans-serif';
  ctx.fillStyle = '#dce5f8';
  ctx.fillText(rows[0] ?? '', x + w / 2, y + 12);
  for (let i = 1; i < rows.length; i++) {
    const line = y + 25 + (i - 1) * 35;
    ctx.fillStyle = '#183045';
    ctx.fillRect(x + 3, line + 1, w - 6, 30);
    ctx.fillStyle = i === 1 ? '#5cff94' : '#91dafb';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(rows[i] ?? '', x + w / 2, line + 17, w - 10);
  }
}

export function createInstrumentFaces() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Unable to create the cockpit instrument atlas.');
  const ctx = context;
  ctx.fillStyle = '#101317';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  function panel(x: number, y: number, z: number, tilt: number) {
    const c = Math.cos(tilt * DEG_TO_RAD);
    const s = Math.sin(tilt * DEG_TO_RAD);
    return (cx: number, cy: number, depth: number, width: number, height: number, tile: Region) => {
      const start = positions.length / 3;
      for (const u of [0, 1]) {
        for (const v of [0, 1]) {
          const py = cy + (0.5 - v) * height;
          positions.push(
            x + cx + (u - 0.5) * width,
            y + py * c - depth * s,
            z + py * s + depth * c,
          );
          uvs.push((tile[0] + u * tile[2]) / WIDTH, (tile[1] + v * tile[3]) / HEIGHT);
        }
      }
      indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
    };
  }
  let nextLabel = 0;
  function legend(label: string, ink = '#c0c7cc'): Region {
    const x = 2 + 63 * (nextLabel % 8);
    const y = 140 + 23 * Math.floor(nextLabel / 8);
    nextLabel++;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText(label, x + 30, y + 10, 55);
    return [x, y, 60, 20];
  }

  const standby = panel(0.418, 0.165, -0.896, -8);
  standby(-0.004, 0.017, 0.0138, STANDBY_WIDTH, STANDBY_HEIGHT, ATTITUDE);
  standby(-0.004, -0.016, 0.0135, STANDBY_WIDTH, STANDBY_HEIGHT, AIR_DATA);
  panel(0, 0.761, -0.7767, 0)(0, 0, 0, 0.033, 0.013, COMPASS);
  const gtc = panel(-0.02, -0.002, -0.748, -42);
  gtc(-0.046, 0.01, 0.0146, 0.076, 0.086, COM);
  gtc(0.046, 0.01, 0.0146, 0.076, 0.086, NAV);

  const controller = panel(-0.05, 0.304, -0.884, -12);
  const lower = ['BC', 'FD', '', 'GP', 'TRK', '', 'VNV', 'IAS', '', 'SEL'];
  ['HDG', 'AP', 'FLC', 'NAV', 'YD', 'VS', 'ALT', 'APR', 'CRS', 'SPD'].forEach((mode, i) => {
    const x = -0.215 + i * 0.038 + (i >= 5 ? 0.024 : 0);
    controller(x, 0.0075, 0.0203, 0.0155, 0.0075, legend(mode));
    const secondary = lower[i];
    if (secondary) controller(x, -0.0085, 0.0203, 0.0155, 0.0075, legend(secondary));
    const lamp = LAMPS[mode];
    if (lamp) controller(x, 0.0143, 0.0178, 0.0096, 0.0027, lamp);
  });
  const brand = legend('GARMIN', '#c0c6ce');
  const comLabel = legend('COM');
  const navLabel = legend('NAV');
  const baroLabel = legend('BARO');
  const courseLabel = legend('CRS');
  for (const x of [-0.255, 0.155]) {
    const bezel = panel(x, 0.156, -0.898, -8);
    bezel(0, 0.111, 0.0196, 0.037, 0.0082, brand);
    bezel(-0.1654, 0.088, 0.0184, 0.016, 0.0057, navLabel);
    bezel(0.1654, 0.088, 0.0184, 0.016, 0.0057, comLabel);
    bezel(-0.1654, -0.052, 0.0184, 0.016, 0.0057, courseLabel);
    bezel(0.1654, -0.052, 0.0184, 0.016, 0.0057, baroLabel);
  }
  const switchPanel = panel(-0.295, -0.01, -0.772, -22);
  ['BAT2', 'BAT1', 'ALT1', 'ALT2', 'AVN'].forEach((label, i) =>
    switchPanel(i === 4 ? 0.016 : -0.068 + i * 0.02, 0.017, 0.0136, 0.015, 0.006, legend(label)),
  );
  ['ICE', 'PITOT', 'NAV', 'STRB', 'LDG'].forEach((label, i) =>
    switchPanel(0.052 + i * 0.024, 0.016, 0.0136, 0.018, 0.006, legend(label)),
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: 0x05080a,
    emissive: 0xffffff,
    emissiveMap: texture,
    roughness: 0.38,
    envMapIntensity: 0.14,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'AvionicsInstrumentFaces';
  mesh.raycast = () => {};

  function update(t: FlightTelemetry, nav: ActiveNavSolution, autopilot: boolean): void {
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, WIDTH, 136);
    drawStandby(ctx, t);
    drawCompass(ctx, t.headingDeg);
    const radio = getRadioStation(t.radioStation ?? 'off');
    drawController(ctx, COM, [
      'COM 1',
      radio.freqMhz,
      radio.callsign,
      t.radioState?.toUpperCase() ?? 'OFF',
    ]);
    drawController(ctx, NAV, [
      nav.mode,
      nav.waypointName,
      pad3(nav.bearingDeg) + '°',
      nav.distanceNm === null
        ? Math.round(t.groundSpeedKt ?? t.tasKt) + ' KT'
        : nav.distanceNm.toFixed(1) + ' NM',
    ]);
    if (autopilot) {
      ctx.fillStyle = '#64fb8b';
      ctx.fillRect(...AP_LAMP);
      ctx.fillRect(...(nav.mode === 'GPS' ? NAV_LAMP : HDG_LAMP));
      if (t.altMode === 'ALT') ctx.fillRect(...ALT_LAMP);
    }
    texture.needsUpdate = true;
  }
  return {
    mesh,
    update,
    dispose() {
      canvas.width = canvas.height = 0;
      if (!mesh.parent) {
        geometry.dispose();
        material.dispose();
        texture.dispose();
      }
    },
  };
}
