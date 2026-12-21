import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import { cameraProjectionMatrix, positionLocal, vec4 } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { soundSpeedKt } from '@/simulation/flight-atmosphere';
import type { FlightTelemetry } from '@/contracts';
import { HUD_LAYER } from '@/config/constants';
import { bearing, box, path, rad, text, value, type Context } from './fighter-symbols';
import { weaponReadout } from './weapon-readout';
import { stroke } from './jet-displays';

const ink = '#64ff91';
const focal = 1024;

// The virtual image is one metre wide at unit distance. Project pitch marks
// through the same eye as the scenery, including the tangent at steep attitudes.
function ladder(c: Context, f: FlightTelemetry) {
  if (!Number.isFinite(f.pitchDeg) || !Number.isFinite(f.rollDeg)) {
    text(c, 'ATT', 0, 46, '#ffb140', 18);
    return;
  }
  c.save();
  c.beginPath();
  c.rect(-232, -147, 464, 351);
  c.clip();
  const bank = -f.rollDeg * rad;
  c.rotate(bank);
  for (let pitch = -90; pitch <= 90; pitch += 5) {
    const delta = f.pitchDeg - pitch;
    if (Math.abs(delta) > 16) continue;
    const y = focal * Math.tan(delta * rad);
    for (const side of [-1, 1]) {
      c.globalAlpha = 1;
      if (pitch === 0) {
        stroke(c, side * 24, y, side * 222, y, ink, 2.4);
        continue;
      }
      // Fade each side before its rotated digits touch the heading ribbon.
      const labelY = side * 106 * Math.sin(bank) + y * Math.cos(bank);
      const labelX = side * 106 * Math.cos(bank) - y * Math.sin(bank);
      const clearance = Math.min(232 - Math.abs(labelX), labelY + 147, 204 - labelY);
      if (clearance <= 14) continue;
      c.globalAlpha = Math.min(1, (clearance - 14) / 22);
      if (pitch < 0) c.setLineDash([13, 6]);
      path(c, ink, 1.9, side * 26, y, side * 83, y, side * 83, y + Math.sign(pitch) * 9);
      c.setLineDash([]);
      text(c, String(Math.abs(pitch)), side * 106, y, ink, 13);
    }
  }
  c.restore();
}

export function createFighterVisor(bag: DisposableBag) {
  const { ctx: c, texture } = createPaint(1024, 512, bag);
  texture.flipY = true;
  const surface = bag.track(new THREE.PlaneGeometry(1, 0.5).translate(0, 0, -1));
  const material = bag.track(
    new THREE.MeshBasicNodeMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  // Lock the helmet visor to camera view space so the HUD follows the pilot's
  // head orientation and stays centered in the field of view.
  material.vertexNode = cameraProjectionMatrix.mul(vec4(positionLocal, 1));
  const mesh = new THREE.Mesh(surface, material);
  mesh.name = 'F35_Visor';
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.layers.set(HUD_LAYER);
  mesh.renderOrder = 999;
  c.translate(512, 256);
  c.shadowColor = '#002d18df';
  c.shadowBlur = 3;
  c.shadowOffsetY = 1;
  function update(f: FlightTelemetry, daylight: number) {
    material.opacity = 0.43 + daylight * 0.32;
    c.clearRect(-512, -256, 1024, 512);
    ladder(c, f);
    path(c, ink, 2.1, -27, 0, -14, 0, -8, 6, 0, -3, 8, 6, 14, 0, 27, 0);
    box(c, -370, -19, 86, 38, ink, 2.1);
    box(c, 284, -19, 114, 38, ink, 2.1);
    // Keep the visor data above the panel's TAS and engine readouts.
    text(c, 'G ' + value(f.gLoad, 1), -362, -92, ink, 15, 'left');
    text(c, 'AOA ' + value(f.aoaDeg, 1), -362, -66, ink, 15, 'left');
    const weapon = weaponReadout(f);
    if (weapon) {
      text(
        c,
        weapon.name + ' ' + weapon.value,
        -362,
        -124,
        weapon.low ? '#ffb140' : ink,
        15,
        'left',
      );
    }
    text(c, 'KIAS', -327, -37, ink, 13);
    text(c, 'M ' + value(f.tasKt / soundSpeedKt(f.oatC), 2), -327, 34, ink, 15);
    text(c, value(f.iasKt), -327, 0, ink, 19);
    text(c, 'R ' + value(f.aglFt), 294, -92, ink, 15, 'left');
    text(c, value(f.vsiFpm), 294, -66, ink, 15, 'left');
    text(c, 'FT', 341, -37, ink, 13);
    text(c, value(f.altFt), 341, 0, ink, 19);
    if (Number.isFinite(f.headingDeg)) {
      const start = Math.round(f.headingDeg / 5);
      for (let i = start - 3; i <= start + 3; i++) {
        const x = focal * Math.tan((5 * i - f.headingDeg) * rad);
        if (Math.abs(x) > 252 || Math.abs(x) < 55) continue;
        stroke(c, x, -154, x, -164, ink, 2);
        if (i % 2 === 0) text(c, String(((i + 72) % 72) / 2).padStart(2, '0'), x, -184, ink, 15);
      }
    }
    box(c, -42, -198, 84, 29, ink, 1.9);
    text(c, bearing(f.headingDeg), 0, -183, ink, 16);
    texture.needsUpdate = true;
  }
  return { mesh, update };
}
