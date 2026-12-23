import {
  FLEET,
  aircraftDefinition,
  supportsMarkings,
  type AircraftId,
  type MarkableId,
} from '@/config/fleet.catalog';
import {
  CREATOR,
  type AircraftFinish,
  type VehicleFinish,
  type Insignia,
  type Marking,
} from '@/config/liveries.catalog';
import { isRecord } from '@/platform/records';

export const MARK_LIMITS = { airline: 24, github: 39, x: 15 } as const;
export const MARKS = ['airline', 'github', 'x'] as const;
export type Mark = keyof Insignia;

export function factoryFinish(id: MarkableId): AircraftFinish;
export function factoryFinish(id: AircraftId): VehicleFinish;
export function factoryFinish(id: AircraftId): VehicleFinish {
  if (supportsMarkings(id)) return { livery: FLEET[id].liveries[0], ...CREATOR };
  const livery = aircraftDefinition(id).liveries[0];
  if (!livery) throw new Error('No livery for ' + id);
  return { livery };
}

export function cleanMark(field: Mark, text: string): string {
  const value = text.normalize('NFC').trim();
  return field === 'airline' ? value.replace(/\s+/gu, ' ') : value.replace(/^@/, '');
}

export function markLength(field: Mark, value: string) {
  return Array.from(cleanMark(field, value)).length;
}

export function validMark(field: Mark, value: string): boolean {
  const text = cleanMark(field, value);
  if (!text || markLength(field, value) > MARK_LIMITS[field]) return false;
  switch (field) {
    case 'airline':
      return /[\p{L}\p{N}]/u.test(text) && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(text);
    case 'github':
      return /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(text);
    case 'x':
      return /^[a-z0-9_]+$/i.test(text);
  }
}

function parseMark(field: Mark, raw: unknown): Marking {
  if (!isRecord(raw) || typeof raw['visible'] !== 'boolean' || typeof raw['text'] !== 'string')
    return CREATOR[field];
  const text = raw['text'];
  if (!validMark(field, text)) return { visible: false, text: '' };
  return { visible: raw['visible'], text: cleanMark(field, text) };
}

export function readFinish(id: MarkableId, raw: unknown): AircraftFinish;
export function readFinish(id: AircraftId, raw: unknown): VehicleFinish;
export function readFinish(id: AircraftId, raw: unknown): VehicleFinish {
  if (!isRecord(raw)) return factoryFinish(id);
  if (!supportsMarkings(id)) {
    const livery = aircraftDefinition(id).liveries.find((key) => key === raw['livery']);
    return livery ? { livery } : factoryFinish(id);
  }
  const available = FLEET[id].liveries;
  return {
    livery: available.find((key) => key === raw['livery']) ?? available[0],
    airline: parseMark('airline', raw['airline']),
    github: parseMark('github', raw['github']),
    x: parseMark('x', raw['x']),
  };
}

export function sameFinish(a: VehicleFinish, b: VehicleFinish): boolean {
  if (a.livery !== b.livery) return false;
  if (!('airline' in a) || !('airline' in b)) return !('airline' in a || 'airline' in b);
  return MARKS.every(
    (field) => a[field].visible === b[field].visible && a[field].text === b[field].text,
  );
}

export function tailLetters(name: string): string {
  const words = name.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = words[0] ?? '';
  const last = words.at(-1) ?? '';
  if (words.length < 2) return Array.from(first).slice(0, 2).join('');
  return (Array.from(first)[0] ?? '') + (Array.from(last)[0] ?? '');
}
