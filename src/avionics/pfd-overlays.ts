import { METERS_TO_FEET } from '@/config/constants';
import { getRadioStation } from '@/config/radio.catalog';
import { formatLatLon } from '@/navigation';
import type { FlightTelemetry } from '@/contracts';
import { DEG_TO_RAD, pad3, SCREEN_W, type ActiveNavSolution } from './canvas-primitives';

export function drawPfdHsi(
  ctx: CanvasRenderingContext2D,
  cx: number,
  t: FlightTelemetry,
  nav: ActiveNavSolution,
): void {
  const hsiCx = cx;
  const hsiCy = 496;
  const hsiR = 104;

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 22, 0.86)';
  ctx.beginPath();
  ctx.arc(hsiCx, hsiCy, hsiR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(205, 226, 255, 0.56)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.translate(hsiCx, hsiCy);
  ctx.rotate(-t.headingDeg * DEG_TO_RAD);

  ctx.strokeStyle = '#dce8f8';
  ctx.fillStyle = '#edf5ff';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let deg = 0; deg < 360; deg += 10) {
    const rad = (deg - 90) * DEG_TO_RAD;
    const major = deg % 30 === 0;
    const rIn = major ? hsiR - 14 : hsiR - 8;
    ctx.lineWidth = major ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * rIn, Math.sin(rad) * rIn);
    ctx.lineTo(Math.cos(rad) * (hsiR - 2), Math.sin(rad) * (hsiR - 2));
    ctx.stroke();

    if (major) {
      const label =
        deg === 0
          ? 'N'
          : deg === 90
            ? 'E'
            : deg === 180
              ? 'S'
              : deg === 270
                ? 'W'
                : String(deg / 10);
      ctx.save();
      ctx.rotate(deg * DEG_TO_RAD);
      ctx.fillText(label, 0, -(hsiR - 27));
      ctx.restore();
    }
  }

  ctx.save();
  ctx.rotate(nav.bearingDeg * DEG_TO_RAD);
  ctx.strokeStyle = '#e879f9';
  ctx.fillStyle = '#e879f9';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -(hsiR - 16));
  ctx.lineTo(0, -(hsiR - 58));
  ctx.moveTo(0, hsiR - 58);
  ctx.lineTo(0, hsiR - 18);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -(hsiR - 12));
  ctx.lineTo(-8, -(hsiR - 28));
  ctx.lineTo(8, -(hsiR - 28));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.lineTo(0, 34);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  ctx.fillStyle = '#f0f6ff';
  ctx.beginPath();
  ctx.moveTo(hsiCx, hsiCy - 18);
  ctx.lineTo(hsiCx + 3, hsiCy - 5);
  ctx.lineTo(hsiCx + 19, hsiCy + 3);
  ctx.lineTo(hsiCx + 19, hsiCy + 7);
  ctx.lineTo(hsiCx + 3, hsiCy + 4);
  ctx.lineTo(hsiCx + 3, hsiCy + 14);
  ctx.lineTo(hsiCx + 9, hsiCy + 18);
  ctx.lineTo(hsiCx - 9, hsiCy + 18);
  ctx.lineTo(hsiCx - 3, hsiCy + 14);
  ctx.lineTo(hsiCx - 3, hsiCy + 4);
  ctx.lineTo(hsiCx - 19, hsiCy + 7);
  ctx.lineTo(hsiCx - 19, hsiCy + 3);
  ctx.lineTo(hsiCx - 3, hsiCy - 5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#050910';
  ctx.strokeStyle = '#edf5ff';
  ctx.lineWidth = 2;
  ctx.fillRect(hsiCx - 44, hsiCy - hsiR - 24, 88, 30);
  ctx.strokeRect(hsiCx - 44, hsiCy - hsiR - 24, 88, 30);
  ctx.fillStyle = '#f2f7ff';
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${pad3(t.headingDeg)}°`, hsiCx, hsiCy - hsiR - 8);
  ctx.restore();
}

export function drawPfdCornerBoxes(ctx: CanvasRenderingContext2D, t: FlightTelemetry): void {
  const roundedOat = Math.round(t.oatC);
  const areaLabel = (t.locationTag || t.locationLabel || 'GLOBAL').slice(0, 14).toUpperCase();

  ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
  ctx.fillRect(24, 514, 206, 82);
  ctx.strokeStyle = 'rgba(180, 210, 245, 0.42)';
  ctx.strokeRect(24, 514, 206, 82);
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('OAT', 36, 536);
  ctx.fillStyle = '#eef5ff';
  ctx.textAlign = 'right';
  ctx.fillText(`${roundedOat >= 0 ? '+' : ''}${roundedOat}°C`, 216, 536);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('LOAD', 36, 560);
  ctx.fillStyle = '#eef5ff';
  ctx.textAlign = 'right';
  ctx.fillText(`${t.gLoad.toFixed(2)} G`, 216, 560);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('FLAPS', 36, 584);
  ctx.fillStyle = '#28c76f';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(t.flaps * 100)}%`, 216, 584);

  ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
  ctx.fillRect(796, 514, 208, 82);
  ctx.strokeStyle = 'rgba(180, 210, 245, 0.42)';
  ctx.strokeRect(796, 514, 208, 82);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('AGL', 808, 536);
  ctx.fillStyle = t.aglFt < 800 ? '#f59e0b' : '#28c76f';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(t.aglFt)} FT`, 992, 536);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('AREA', 808, 560);
  ctx.fillStyle = '#e879f9';
  ctx.textAlign = 'right';
  ctx.fillText(areaLabel, 992, 560);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('WX', 808, 584);
  ctx.fillStyle = t.weather === 'imc-storm' ? '#f59e0b' : '#eef5ff';
  ctx.textAlign = 'right';
  const wxShort =
    t.weather === 'sky-clear'
      ? 'SKC'
      : t.weather === 'golden-cumulus'
        ? 'SCT CLD'
        : t.weather === 'clear-alpine'
          ? 'CAVOK'
          : t.weather === 'overcast-rain'
            ? 'OVC RA'
            : t.weather === 'imc-storm'
              ? 'IMC STORM'
              : 'TSRA';
  ctx.fillText(wxShort, 992, 584);
}

export function drawPfdTopBanner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  elapsed: number,
  t: FlightTelemetry,
  nav: ActiveNavSolution,
  autopilot: boolean,
): void {
  const roundedOat = Math.round(t.oatC);
  const targetAltM = t.msaActive ? t.msaFloorM : t.selectedAltM;
  const targetAltFt = Math.round((targetAltM * METERS_TO_FEET) / 100) * 100;
  const targetAltLabel =
    targetAltFt >= 18000 ? `FL${Math.round(targetAltFt / 100)}` : `${targetAltFt}FT`;
  const altModeTag = t.msaActive ? 'MSA' : t.altMode;

  ctx.fillStyle = '#070c14';
  ctx.fillRect(0, 0, SCREEN_W, 54);
  ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 54);
  ctx.lineTo(SCREEN_W, 54);
  ctx.stroke();

  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(
    nav.mode === 'GPS' ? `NAV1 ${nav.waypointName}` : `HDG ${pad3(t.headingDeg)}°`,
    18,
    18,
  );

  const radioStation = getRadioStation(t.radioStation ?? 'off');
  const radioState = t.radioState ?? (radioStation.id === 'off' ? 'off' : 'playing');
  if (radioStation.id === 'off' || radioState === 'off') {
    ctx.fillStyle = '#64748b';
    ctx.fillText(`COM1 ${radioStation.freqMhz} STBY`, 18, 39);
  } else {
    const pulse = 0.6 + 0.4 * Math.sin(elapsed * 6.0);
    if (radioState === 'connecting') {
      ctx.fillStyle = `rgba(245, 158, 11, ${pulse.toFixed(2)})`;
      ctx.fillText(`COM1 ${radioStation.freqMhz} ${radioStation.callsign}`, 18, 39);
    } else if (radioState === 'error') {
      ctx.fillStyle = '#f87171';
      ctx.fillText(`COM1 ${radioStation.freqMhz} ERR`, 18, 39);
    } else {
      ctx.fillStyle = '#28c76f';
      ctx.beginPath();
      ctx.arc(10, 39, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(`COM1 ${radioStation.freqMhz} ${radioStation.callsign}`, 18, 39);
    }
  }

  ctx.fillStyle = '#e879f9';
  ctx.textAlign = 'center';
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  const distance = nav.distanceNm === null ? '' : ` · DIS ${nav.distanceNm.toFixed(1)} NM`;
  const groundSpeed = Math.round(t.groundSpeedKt ?? t.tasKt);
  ctx.fillText(`GPS · ${nav.waypointName}${distance} · GS ${groundSpeed} KT`, cx, 19, 535);
  ctx.fillStyle = !autopilot ? '#dbe4ed' : t.msaActive ? '#fbbf24' : '#28c76f';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    autopilot
      ? `AP   ${altModeTag} ${targetAltLabel}   ${nav.mode}   YD`
      : `MANUAL   SEL ${targetAltLabel}`,
    cx,
    40,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`OAT ${roundedOat >= 0 ? '+' : ''}${roundedOat}°C`, SCREEN_W - 18, 18);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(formatLatLon(t.lat, t.lon, 2), SCREEN_W - 18, 39);
}

export function drawPfdAnnunciators(
  ctx: CanvasRenderingContext2D,
  cx: number,
  elapsed: number,
  t: FlightTelemetry,
): void {
  const flashOn = Math.floor(elapsed * 4.5) % 2 === 0;
  if (t.stall && flashOn) {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 110, 68, 220, 40);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 110, 68, 220, 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('STALL', cx, 89);
  } else if (t.aglFt < 450 && !t.onGround && flashOn) {
    ctx.fillStyle = '#d97706';
    ctx.fillRect(cx - 125, 68, 250, 40);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 125, 68, 250, 40);
    ctx.fillStyle = '#090d16';
    ctx.font = '900 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TERRAIN', cx, 89);
  } else if (t.weather === 'imc-storm') {
    ctx.fillStyle = flashOn ? 'rgba(217, 119, 6, 0.92)' : 'rgba(180, 83, 9, 0.78)';
    ctx.fillRect(cx - 138, 66, 276, 30);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(cx - 138, 66, 276, 30);
    ctx.fillStyle = '#090d16';
    ctx.font = '900 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('IMC STORM · FLY G1000', cx, 82);
  }
}
