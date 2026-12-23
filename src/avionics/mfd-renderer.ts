import { GRAND_TOUR_WAYPOINTS, WORLD_ATLAS_BOUNDS } from '@/config/regions.catalog';
import type { createWeatherSweep } from './synthetic-vision';
import { formatLatLon } from '@/navigation';
import type { FlightTelemetry, SatelliteMapSource } from '@/contracts';
import {
  clamp,
  DEG_TO_RAD,
  drawArcGauge,
  drawHorizontalBar,
  drawSoftkeyBar,
  hasDrawableDimensions,
  NM_TO_METERS,
  pad3,
  SCREEN_H,
  SCREEN_W,
  tourFixLabel,
  type ActiveNavSolution,
} from './canvas-primitives';

export function renderMfd(
  ctx: CanvasRenderingContext2D,
  elapsed: number,
  t: FlightTelemetry,
  nav: ActiveNavSolution,
  satelliteMapSource: SatelliteMapSource | null,
  getFallbackTopoCanvas: () => HTMLCanvasElement,
  radar?: ReturnType<typeof createWeatherSweep>,
): void {
  const hasSatMap = Boolean(satelliteMapSource && hasDrawableDimensions(satelliteMapSource.image));

  ctx.save();
  ctx.fillStyle = '#060a11';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  ctx.fillStyle = '#070c14';
  ctx.fillRect(0, 0, SCREEN_W, 52);
  ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 52);
  ctx.lineTo(SCREEN_W, 52);
  ctx.stroke();

  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e879f9';
  ctx.fillText(`${nav.mode === 'HDG' ? 'HDG' : 'DTK'} ${pad3(nav.bearingDeg)}°`, 18, 26);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(
    nav.distanceNm === null ? 'DIS –.– NM' : `DIS ${nav.distanceNm.toFixed(1)} NM`,
    150,
    26,
  );
  ctx.fillStyle = '#28c76f';
  ctx.fillText(`GS ${Math.round(t.groundSpeedKt ?? t.tasKt)} KT`, 312, 26);
  ctx.fillStyle = '#eef5ff';
  ctx.textAlign = 'center';
  ctx.font = '800 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  const mapTitle = (t.locationLabel || nav.waypointName || 'REAL EARTH').slice(0, 22).toUpperCase();
  ctx.fillText(hasSatMap ? `SAT MAP · ${mapTitle}` : `TOPO MAP · ${mapTitle}`, 636, 26);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('TSIO-550-K 315HP', SCREEN_W - 14, 26);

  const eisW = 248;
  ctx.fillStyle = '#090f1a';
  ctx.fillRect(0, 52, eisW, 556);
  ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(eisW, 52);
  ctx.lineTo(eisW, 608);
  ctx.stroke();

  const rpmFrac = clamp((t.rpm - 800) / 1900, 0, 1);
  drawArcGauge(ctx, 124, 128, 56, rpmFrac, 'RPM', `${Math.round(t.rpm)}`, '#28c76f', 0.88);

  const turboBoost = t.altFt >= 20000 ? 2.1 : 0.6;
  const manIn = clamp(16.5 + t.throttle * 19.2 + turboBoost, 16.0, 36.5);
  const manFrac = clamp((manIn - 12) / 26, 0, 1);
  drawArcGauge(ctx, 124, 248, 56, manFrac, 'MAN IN', manIn.toFixed(1), '#38bdf8', 0.92);

  const pctPower = Math.round(clamp(t.throttle * 96, 28, 100));
  ctx.fillStyle = '#0d1626';
  ctx.fillRect(18, 306, eisW - 36, 36);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.strokeRect(18, 306, eisW - 36, 36);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('% PWR', 28, 325);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${pctPower}%`, eisW - 28, 325);

  const fflowGph = 10.4 + t.throttle * 9.8;
  const titF = 1320 + t.throttle * 310 + (t.altFt >= 20000 ? 55 : 0);
  const oilPsi = 54 + t.throttle * 13;
  const oilTempF = 180 + t.throttle * 22;

  drawHorizontalBar(
    ctx,
    18,
    356,
    eisW - 36,
    'FFLOW GPH',
    fflowGph.toFixed(1),
    (fflowGph - 6) / 16,
    '#28c76f',
  );
  drawHorizontalBar(
    ctx,
    18,
    404,
    eisW - 36,
    'TIT °F',
    `${Math.round(titF)}`,
    (titF - 1100) / 650,
    '#f59e0b',
  );
  drawHorizontalBar(
    ctx,
    18,
    452,
    eisW - 36,
    'OIL PSI',
    `${Math.round(oilPsi)}`,
    (oilPsi - 20) / 70,
    '#28c76f',
  );
  drawHorizontalBar(
    ctx,
    18,
    500,
    eisW - 36,
    'OIL °F',
    `${Math.round(oilTempF)}`,
    (oilTempF - 120) / 120,
    '#28c76f',
  );
  drawHorizontalBar(ctx, 18, 548, eisW - 36, 'FUEL L/R GAL', '42 / 42', 0.88, '#38bdf8');

  const mapX = eisW + 2;
  const mapY = 54;
  const mapW = SCREEN_W - mapX - 2;
  const mapH = 552;
  const mapCx = mapX + mapW * 0.5;
  const mapCy = mapY + mapH * 0.54;

  const rangeRingR = 205;
  const rangeNm = 25;
  const pxPerMeter = rangeRingR / (rangeNm * NM_TO_METERS);

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX, mapY, mapW, mapH);
  ctx.clip();

  ctx.fillStyle = '#071d3a';
  ctx.fillRect(mapX, mapY, mapW, mapH);

  ctx.save();
  ctx.translate(mapCx, mapCy);
  ctx.rotate(-t.headingDeg * DEG_TO_RAD);

  ctx.imageSmoothingEnabled = true;

  if (satelliteMapSource && hasDrawableDimensions(satelliteMapSource.image)) {
    const spanW = (satelliteMapSource.maxX - satelliteMapSource.minX) * pxPerMeter;
    const spanH = (satelliteMapSource.maxZ - satelliteMapSource.minZ) * pxPerMeter;
    const imgLeft = (satelliteMapSource.minX - t.posX) * pxPerMeter;
    const imgTop = (satelliteMapSource.minZ - t.posZ) * pxPerMeter;
    ctx.drawImage(satelliteMapSource.image, imgLeft, imgTop, spanW, spanH);
  } else {
    const spanW = (WORLD_ATLAS_BOUNDS.maxX - WORLD_ATLAS_BOUNDS.minX) * pxPerMeter;
    const spanH = (WORLD_ATLAS_BOUNDS.maxZ - WORLD_ATLAS_BOUNDS.minZ) * pxPerMeter;
    const imgLeft = (WORLD_ATLAS_BOUNDS.minX - t.posX) * pxPerMeter;
    const imgTop = (WORLD_ATLAS_BOUNDS.minZ - t.posZ) * pxPerMeter;
    ctx.drawImage(getFallbackTopoCanvas(), imgLeft, imgTop, spanW, spanH);
  }

  ctx.fillStyle = 'rgba(5, 12, 24, 0.16)';
  ctx.fillRect(-mapW, -mapH, mapW * 2, mapH * 2);

  const toMapX = (wx: number) => (wx - t.posX) * pxPerMeter;
  const toMapY = (wz: number) => (wz - t.posZ) * pxPerMeter;

  radar?.draw(ctx, t, elapsed, pxPerMeter);

  if (nav.mode === 'GPS') {
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const mx = toMapX(wp.x);
      const my = toMapY(wp.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.stroke();

    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const mx = toMapX(wp.x);
      const my = toMapY(wp.z);
      const isActive = i === t.tourWaypointIndex;
      const label = tourFixLabel(i);

      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(t.headingDeg * DEG_TO_RAD);

      ctx.fillStyle = isActive ? '#f0abfc' : '#e879f9';
      ctx.strokeStyle = '#070c14';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 7);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const labelW = label.length * 8.4 + 10;
      ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
      ctx.fillRect(10, -10, labelW, 20);
      ctx.fillStyle = isActive ? '#f5d0fe' : '#f8fafc';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 14, 0);
      ctx.restore();
    }
  }

  ctx.restore();

  ctx.strokeStyle = 'rgba(226, 238, 255, 0.68)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(mapCx, mapCy, rangeRingR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(226, 238, 255, 0.34)';
  ctx.beginPath();
  ctx.arc(mapCx, mapCy, rangeRingR * 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#070c14';
  ctx.fillRect(mapCx - rangeRingR - 22, mapCy - 12, 60, 24);
  ctx.strokeStyle = 'rgba(200, 224, 255, 0.55)';
  ctx.strokeRect(mapCx - rangeRingR - 22, mapCy - 12, 60, 24);
  ctx.fillStyle = '#f0f6ff';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('25 NM', mapCx - rangeRingR + 8, mapCy);

  ctx.save();
  ctx.translate(mapCx, mapCy);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#070c14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.lineTo(4, -6);
  ctx.lineTo(22, 3);
  ctx.lineTo(22, 8);
  ctx.lineTo(4, 5);
  ctx.lineTo(4, 15);
  ctx.lineTo(11, 20);
  ctx.lineTo(-11, 20);
  ctx.lineTo(-4, 15);
  ctx.lineTo(-4, 5);
  ctx.lineTo(-22, 8);
  ctx.lineTo(-22, 3);
  ctx.lineTo(-4, -6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(7, 12, 20, 0.84)';
  ctx.fillRect(mapX + 12, mapY + 10, 154, 28);
  ctx.strokeStyle = 'rgba(200, 224, 255, 0.45)';
  ctx.strokeRect(mapX + 12, mapY + 10, 154, 28);
  ctx.fillStyle = '#f0f6ff';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(hasSatMap ? 'TRK UP · SAT' : 'TRK UP · TOPO', mapX + 89, mapY + 24);

  if (t.weather === 'overcast-rain' || t.weather === 'thunderstorm' || t.weather === 'imc-storm') {
    const hasMagenta = t.weather === 'imc-storm';
    const boxW = hasMagenta ? 168 : 144;
    ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
    ctx.fillRect(mapX + mapW - boxW - 12, mapY + 10, boxW, 30);
    ctx.strokeStyle = hasMagenta ? 'rgba(232, 121, 249, 0.65)' : 'rgba(56, 189, 248, 0.55)';
    ctx.strokeRect(mapX + mapW - boxW - 12, mapY + 10, boxW, 30);
    ctx.fillStyle = hasMagenta ? '#f0abfc' : '#38bdf8';
    ctx.textAlign = 'left';
    ctx.fillText('WX SIM', mapX + mapW - boxW - 2, mapY + 25);
    const swatchStart = mapX + mapW - (hasMagenta ? 96 : 76);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(swatchStart, mapY + 18, 16, 14);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(swatchStart + 20, mapY + 18, 16, 14);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(swatchStart + 40, mapY + 18, 16, 14);
    if (hasMagenta) {
      ctx.fillStyle = '#e879f9';
      ctx.fillRect(swatchStart + 60, mapY + 18, 16, 14);
    }
  }

  const altRoundedFt = Math.round(t.altFt / 100) * 100;
  const altTag =
    altRoundedFt >= 18000 ? `FL${Math.round(altRoundedFt / 100)}` : `${altRoundedFt}FT`;
  const vsiRound = Math.round(t.vsiFpm / 50) * 50;
  const vsiText = `${vsiRound >= 0 ? '+' : ''}${vsiRound}`;
  ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
  ctx.fillRect(mapX + 12, mapY + mapH - 38, 396, 28);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
  ctx.strokeRect(mapX + 12, mapY + mapH - 38, 396, 28);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `POS ${formatLatLon(t.lat, t.lon, 2)}  ·  ${altTag}  ·  VSI ${vsiText}`,
    mapX + 22,
    mapY + mapH - 24,
  );

  ctx.restore();

  drawSoftkeyBar(ctx, [
    'ENGINE',
    'MAP',
    'SAT MAP',
    'WX SIM',
    'TOPO',
    'TRFC',
    'CHKLIST',
    'WPT',
    'PROC',
    'FPL',
    'MENU',
    'BACK',
  ]);

  ctx.restore();
}
