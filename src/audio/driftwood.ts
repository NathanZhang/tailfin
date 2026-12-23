import type { Note } from './score';

type Bar = readonly [voicing: readonly [number, number, number, number], ...melody: number[]];
const d = [38, 45, 54, 57] as const;
const d2 = [42, 50, 57, 62] as const;
const g = [43, 50, 55, 59] as const;
const em = [40, 47, 55, 62] as const;
const bm = [47, 54, 59, 62] as const;
const a = [45, 52, 57, 61] as const;
const sus = [45, 52, 55, 62] as const;
const c = [48, 52, 55, 62] as const;
const theme: Bar[] = [
  [d, 66, 0, 0, 64, 62, 0],
  [g, 59, 0, 62, 64, 0, 62],
  [d2, 57, 0, 0, 62, 0, 66],
  [a, 64, 0, 0, 0, 0, 0],
  [bm, 66, 0, 0, 69, 0, 66],
  [g, 64, 0, 62, 59, 0, 57],
  [em, 55, 0, 0, 59, 0, 62],
  [sus, 64, 0, 0, 0, 61, 62],
  [d, 66, 0, 0, 64, 62, 0],
  [g, 59, 0, 62, 67, 0, 66],
  [d2, 64, 0, 0, 62, 0, 61],
  [a, 57, 0, 0, 0, 0, 0],
  [g, 59, 62, 0, 67, 0, 66],
  [d2, 64, 0, 62, 57, 0, 54],
  [em, 55, 0, 0, 62, 0, 64],
  [a, 61, 0, 0, 0, 0, 57],
  [bm, 69, 0, 0, 66, 0, 62],
  [a, 64, 0, 0, 69, 0, 71],
  [g, 67, 0, 0, 66, 64, 62],
  [d, 57, 0, 0, 0, 0, 62],
  [c, 67, 0, 0, 64, 0, 62],
  [g, 59, 0, 0, 62, 0, 59],
  [em, 55, 0, 57, 59, 0, 62],
  [sus, 64, 0, 0, 67, 0, 64],
  [d, 66, 0, 0, 64, 62, 0],
  [g, 59, 0, 62, 67, 0, 66],
  [bm, 69, 0, 0, 66, 0, 64],
  [a, 61, 0, 0, 0, 0, 57],
  [g, 59, 0, 62, 64, 0, 67],
  [d2, 66, 0, 0, 64, 0, 62],
  [sus, 64, 0, 62, 61, 0, 57],
  [d, 62, 0, 0, 0, 0, 0],
];

export function driftwood(bar: number) {
  const [voicing, ...lead] = theme[bar % theme.length]!;
  const cycle = Math.floor(bar / theme.length);
  const beatSeconds = (60 / (79 + 0.8 * Math.cos(0.5 * bar))) * (bar % 8 === 7 ? 1.055 : 1);
  const notes: Note[] = [];
  const space = bar % 8 === 7 || bar % 16 === 3;
  const pick = (pitch: number, step: number, gain: number, hold: number, pan: number) => {
    const feel = Math.sin(7.27 * bar + pitch * 0.89 + step * 0.93);
    notes.push({
      instrument: 'nylon',
      pitch,
      beat: Math.max(0, (step * 2) / 3 + 0.012 * feel),
      velocity: gain * (1 + 0.07 * feel),
      hold,
      pan,
    });
  };
  pick(voicing[0], 0, 0.66, 3.45, -0.22);
  pick(voicing[1], 1, 0.33, 2.18, -0.07);
  if (!space) {
    pick(voicing[2], 2, 0.34, 1.67, 0.02);
    pick(voicing[1], 3, 0.4, 2.32, -0.1);
    pick(voicing[3], 4, 0.24, 1.88, 0.2);
    if ((bar + cycle) % 3 !== 0) pick(voicing[2], 5, 0.25, 2.22, -0.13);
  }
  for (let i = 0; i < lead.length; i++) {
    const pitch = lead[i]!;
    if (pitch)
      pick(pitch, i + 0.042, i === 0 ? 0.73 : i === 3 ? 0.58 : 0.49, i === 0 ? 3.2 : 1.64, 0.16);
  }
  if ((cycle + 1) % 3 !== 0 && bar % 32 >= 16 && bar % 32 < 28) {
    for (let i = 0; i < 3; i++) {
      notes.push({
        instrument: 'ensemble',
        pitch: voicing[i]!,
        beat: 0.02 * i,
        velocity: 0.059,
        pan: i % 2 ? 0.48 : -0.48,
        hold: 4.1,
      });
    }
  }
  return { notes, beatSeconds };
}
