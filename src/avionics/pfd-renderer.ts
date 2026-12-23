import { drawHorizonBackground, panelScaleY } from './attitude';
import { PITCH_PX_PER_DEGREE, type createSyntheticVision } from './synthetic-vision';
import { METERS_TO_FEET } from '@/config/constants';
import type { FlightTelemetry } from '@/contracts';
import {
  clamp,
  DEG_TO_RAD,
  drawSoftkeyBar,
  SCREEN_H,
  SCREEN_W,
  type ActiveNavSolution,
} from './canvas-primitives';
import {
  drawPfdAnnunciators,
  drawPfdCornerBoxes,
  drawPfdHsi,
  drawPfdTopBanner,
} from './pfd-overlays';

const ATTITUDE_Y = panelScaleY(310, 202, SCREEN_W, SCREEN_H);

export function renderPfd(
  ctx: CanvasRenderingContext2D,
  elapsed: number,
  t: FlightTelemetry,
  nav: ActiveNavSolution,
  autopilot: boolean,
  terrainView?: ReturnType<typeof createSyntheticVision>,
): void {
  const cx = SCREEN_W * 0.5;
  const horizonCy = 266;
  const pxPerDeg = PITCH_PX_PER_DEGREE;
  const isFlightLevel = t.altFt >= 18000;

  ctx.save();
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 54, SCREEN_W, 554);
  ctx.clip();

  ctx.translate(cx, horizonCy);
  ctx.scale(1, ATTITUDE_Y);
  ctx.rotate(-t.rollDeg * DEG_TO_RAD);

  const skyGrad = ctx.createLinearGradient(0, -520, 0, 0);
  if (isFlightLevel) {
    skyGrad.addColorStop(0, '#041d4a');
    skyGrad.addColorStop(0.55, '#0f4a99');
    skyGrad.addColorStop(1, '#4c94d8');
  } else {
    skyGrad.addColorStop(0, '#083066');
    skyGrad.addColorStop(0.55, '#1962b8');
    skyGrad.addColorStop(1, '#58a3e0');
  }

  const earthGrad = ctx.createLinearGradient(0, 0, 0, 520);
  if (t.region === 'open-ocean') {
    earthGrad.addColorStop(0, '#1e4b73');
    earthGrad.addColorStop(0.4, '#133454');
    earthGrad.addColorStop(1, '#091b30');
  } else {
    earthGrad.addColorStop(0, '#724c28');
    earthGrad.addColorStop(0.35, '#523418');
    earthGrad.addColorStop(1, '#2b190b');
  }
  drawHorizonBackground(ctx, t.pitchDeg * pxPerDeg, 680, skyGrad, earthGrad);

  terrainView?.draw(ctx, t, elapsed);

  ctx.strokeStyle = '#edf5ff';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-820, 0);
  ctx.lineTo(820, 0);
  ctx.stroke();

  ctx.strokeStyle = '#edf5ff';
  ctx.fillStyle = '#edf5ff';
  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';

  for (let deg = -20; deg <= 20; deg += 5) {
    if (deg === 0) continue;
    const y = -deg * pxPerDeg;
    const isMajor = deg % 10 === 0;
    const halfW = isMajor ? 74 : 38;
    ctx.lineWidth = isMajor ? 2.4 : 1.8;

    ctx.beginPath();
    ctx.moveTo(-halfW, y);
    ctx.lineTo(halfW, y);
    ctx.stroke();

    if (isMajor) {
      const label = String(Math.abs(deg));
      ctx.textAlign = 'right';
      ctx.fillText(label, -halfW - 10, y);
      ctx.textAlign = 'left';
      ctx.fillText(label, halfW + 10, y);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.translate(cx, horizonCy);
  ctx.scale(1, ATTITUDE_Y);
  const rollArcR = 178;
  ctx.strokeStyle = '#e8f2ff';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, rollArcR, -Math.PI * 0.5 - 60 * DEG_TO_RAD, -Math.PI * 0.5 + 60 * DEG_TO_RAD);
  ctx.stroke();

  const rollTicks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
  for (let i = 0; i < rollTicks.length; i += 1) {
    const angleDeg = rollTicks[i] ?? 0;
    const rad = -Math.PI * 0.5 + angleDeg * DEG_TO_RAD;
    const len = angleDeg === 0 ? 0 : angleDeg % 30 === 0 ? 15 : 9;
    if (angleDeg === 0) {
      ctx.fillStyle = '#edf5ff';
      ctx.beginPath();
      ctx.moveTo(0, -rollArcR);
      ctx.lineTo(-9, -rollArcR - 14);
      ctx.lineTo(9, -rollArcR - 14);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(Math.cos(rad) * rollArcR, Math.sin(rad) * rollArcR);
      ctx.lineTo(Math.cos(rad) * (rollArcR + len), Math.sin(rad) * (rollArcR + len));
      ctx.stroke();
    }
  }

  ctx.save();
  ctx.rotate(-t.rollDeg * DEG_TO_RAD);
  ctx.fillStyle = '#edf5ff';
  ctx.beginPath();
  ctx.moveTo(0, -rollArcR + 2);
  ctx.lineTo(-9, -rollArcR + 17);
  ctx.lineTo(9, -rollArcR + 17);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-10, -rollArcR + 20, 20, 5);
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, horizonCy);
  ctx.scale(1, ATTITUDE_Y);
  ctx.fillStyle = '#ffd426';
  ctx.strokeStyle = '#090e17';
  ctx.lineWidth = 2.4;

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-68, 22);
  ctx.lineTo(-42, 22);
  ctx.lineTo(0, 9);
  ctx.lineTo(42, 22);
  ctx.lineTo(68, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillRect(-132, -3, 38, 8);
  ctx.strokeRect(-132, -3, 38, 8);
  ctx.fillRect(94, -3, 38, 8);
  ctx.strokeRect(94, -3, 38, 8);
  ctx.restore();

  const spdX = 24;
  const spdY = 82;
  const spdW = 148;
  const spdH = 382;
  const spdCy = spdY + spdH * 0.5;
  const pxPerKt = 5.4;

  ctx.fillStyle = '#070c14';
  ctx.fillRect(spdX, spdY - 26, spdW, 24);
  ctx.strokeStyle = 'rgba(200, 222, 255, 0.45)';
  ctx.strokeRect(spdX, spdY - 26, spdW, 24);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IAS KT', spdX + spdW * 0.5, spdY - 14);

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 20, 0.76)';
  ctx.fillRect(spdX, spdY, spdW, spdH);
  ctx.strokeStyle = 'rgba(200, 222, 255, 0.48)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(spdX, spdY, spdW, spdH);

  ctx.beginPath();
  ctx.rect(spdX, spdY, spdW, spdH);
  ctx.clip();

  const barX = spdX + spdW - 11;
  const drawSpeedBand = (minKt: number, maxKt: number, color: string, width = 9) => {
    const yTop = spdCy - (maxKt - t.iasKt) * pxPerKt;
    const yBot = spdCy - (minKt - t.iasKt) * pxPerKt;
    ctx.fillStyle = color;
    ctx.fillRect(barX, yTop, width, Math.max(0, yBot - yTop));
  };
  drawSpeedBand(0, 62, '#d93838', 10);
  drawSpeedBand(62, 178, '#28c76f', 9);
  drawSpeedBand(178, 204, '#f5c33b', 9);
  drawSpeedBand(204, 260, '#e53935', 10);
  drawSpeedBand(56, 110, '#eef5ff', 4);

  const minVisibleKt = Math.max(20, Math.floor((t.iasKt - 45) / 10) * 10);
  const maxVisibleKt = Math.ceil((t.iasKt + 45) / 10) * 10;
  ctx.strokeStyle = '#e8f1ff';
  ctx.fillStyle = '#e8f1ff';
  ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let kt = minVisibleKt; kt <= maxVisibleKt; kt += 10) {
    const y = spdCy - (kt - t.iasKt) * pxPerKt;
    const major = kt % 20 === 0;
    ctx.lineWidth = major ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(barX - 2, y);
    ctx.lineTo(barX - (major ? 16 : 9), y);
    ctx.stroke();
    if (major) {
      ctx.fillText(String(kt), barX - 22, y);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#050910';
  ctx.strokeStyle = '#eef5ff';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(spdX + 4, spdCy - 24);
  ctx.lineTo(spdX + spdW - 22, spdCy - 24);
  ctx.lineTo(spdX + spdW - 6, spdCy);
  ctx.lineTo(spdX + spdW - 22, spdCy + 24);
  ctx.lineTo(spdX + 4, spdCy + 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = t.stall ? '#ff4d4f' : '#f2f7ff';
  ctx.font = '800 34px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.round(t.iasKt)), spdX + spdW - 28, spdCy + 1);
  ctx.restore();

  ctx.fillStyle = '#070c14';
  ctx.fillRect(spdX, spdY + spdH + 4, spdW, 34);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.strokeRect(spdX, spdY + spdH + 4, spdW, 34);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAS', spdX + 10, spdY + spdH + 21);
  ctx.fillStyle = '#f0f6ff';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(t.tasKt)}KT`, spdX + spdW - 10, spdY + spdH + 21);

  const altX = 796;
  const altY = 82;
  const altW = 156;
  const altH = 382;
  const altCy = altY + altH * 0.5;
  const pxPer100Ft = 40;

  const targetAltM = t.msaActive ? t.msaFloorM : t.selectedAltM;
  const targetAltFt = Math.round((targetAltM * METERS_TO_FEET) / 100) * 100;
  const targetBannerCore =
    targetAltFt >= 18000 ? `FL${Math.round(targetAltFt / 100)}` : `${targetAltFt} FT`;
  const altBanner = t.msaActive ? `MSA ${targetBannerCore}` : targetBannerCore;

  ctx.fillStyle = '#070c14';
  ctx.fillRect(altX, altY - 26, altW, 24);
  ctx.strokeStyle = t.msaActive
    ? 'rgba(245, 158, 11, 0.9)'
    : isFlightLevel
      ? 'rgba(56, 189, 248, 0.85)'
      : 'rgba(56, 189, 248, 0.6)';
  ctx.strokeRect(altX, altY - 26, altW, 24);
  ctx.fillStyle = t.msaActive ? '#fbbf24' : '#38bdf8';
  ctx.font = '800 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(altBanner, altX + altW * 0.5, altY - 14);

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 20, 0.76)';
  ctx.fillRect(altX, altY, altW, altH);
  ctx.strokeStyle = 'rgba(200, 222, 255, 0.48)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(altX, altY, altW, altH);

  ctx.beginPath();
  ctx.rect(altX, altY, altW, altH);
  ctx.clip();

  const minAltTick = Math.floor((t.altFt - 600) / 100) * 100;
  const maxAltTick = Math.ceil((t.altFt + 600) / 100) * 100;
  ctx.strokeStyle = '#e8f1ff';
  ctx.fillStyle = '#e8f1ff';
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  for (let ft = minAltTick; ft <= maxAltTick; ft += 100) {
    const y = altCy - ((ft - t.altFt) / 100) * pxPer100Ft;
    const major = ft % 200 === 0;
    ctx.lineWidth = major ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(altX, y);
    ctx.lineTo(altX + (major ? 16 : 9), y);
    ctx.stroke();
    if (major && ft >= 0) {
      ctx.fillText(String(ft), altX + 20, y);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#050910';
  ctx.strokeStyle = '#eef5ff';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(altX + altW - 4, altCy - 24);
  ctx.lineTo(altX + 20, altCy - 24);
  ctx.lineTo(altX + 5, altCy);
  ctx.lineTo(altX + 20, altCy + 24);
  ctx.lineTo(altX + altW - 4, altCy + 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f2f7ff';
  ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.round(t.altFt)), altX + altW - 10, altCy + 1);
  ctx.restore();

  ctx.fillStyle = '#070c14';
  ctx.fillRect(altX, altY + altH + 4, altW, 34);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.strokeRect(altX, altY + altH + 4, altW, 34);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`STD ${t.baroInHg.toFixed(2)}`, altX + altW * 0.5, altY + altH + 21);

  const vsiX = 958;
  const vsiW = 46;
  ctx.fillStyle = 'rgba(7, 12, 20, 0.78)';
  ctx.fillRect(vsiX, altY + 28, vsiW, altH - 56);
  ctx.strokeStyle = 'rgba(200, 222, 255, 0.42)';
  ctx.strokeRect(vsiX, altY + 28, vsiW, altH - 56);

  const vsiHalfH = (altH - 76) * 0.5;
  ctx.fillStyle = '#c8d8ee';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  for (const mark of [-2, -1, 0, 1, 2]) {
    const y = altCy - (mark / 2) * vsiHalfH;
    ctx.strokeStyle = '#d4e2f5';
    ctx.beginPath();
    ctx.moveTo(vsiX, y);
    ctx.lineTo(vsiX + 10, y);
    ctx.stroke();
    if (mark !== 0) {
      ctx.fillText(String(Math.abs(mark)), vsiX + 26, y);
    }
  }
  const vsiClamped = clamp(t.vsiFpm / 2000, -1, 1);
  const vsiPtrY = altCy - vsiClamped * vsiHalfH;
  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.moveTo(vsiX + 2, vsiPtrY);
  ctx.lineTo(vsiX + 16, vsiPtrY - 7);
  ctx.lineTo(vsiX + 16, vsiPtrY + 7);
  ctx.closePath();
  ctx.fill();

  const vsiRounded = Math.round(t.vsiFpm / 50) * 50;
  if (Math.abs(vsiRounded) >= 50) {
    ctx.fillStyle = '#070c14';
    ctx.fillRect(vsiX - 6, altY + 2, vsiW + 12, 22);
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.65)';
    ctx.strokeRect(vsiX - 6, altY + 2, vsiW + 12, 22);
    ctx.fillStyle = '#f9a8d4';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${vsiRounded > 0 ? '+' : ''}${vsiRounded}`, vsiX + vsiW * 0.5, altY + 13);
  }

  drawPfdHsi(ctx, cx, t, nav);
  drawPfdCornerBoxes(ctx, t);
  drawPfdTopBanner(ctx, cx, elapsed, t, nav, autopilot);
  drawPfdAnnunciators(ctx, cx, elapsed, t);

  drawSoftkeyBar(ctx, [
    'INSET',
    'SYN VIS',
    'PFD',
    'OBS',
    'CDI',
    'DME',
    'XPDR',
    'IDENT',
    'TMR/REF',
    'NRST',
    'MSG',
    'ALERTS',
  ]);

  ctx.restore();
}
