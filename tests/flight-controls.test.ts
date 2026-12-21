import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMERA_SHOTS } from '@/config/constants';
import {
  APP_KEYS,
  FLIGHT_KEYS,
  STANDARD_PAD,
  appShortcuts,
  flightShortcuts,
  gamepadShortcuts,
} from '@/config/flight-controls';

describe('flight control bindings', () => {
  it('uses distinct physical keys, axes and buttons for simultaneous actions', () => {
    const codes = [
      ...Object.values(APP_KEYS),
      ...Object.values(FLIGHT_KEYS).flat(),
      ...CAMERA_SHOTS.map((shot) => `Digit${shot.id}`),
    ];
    const buttons = Object.values(STANDARD_PAD).filter((binding) => 'button' in binding);
    const axes = Object.values(STANDARD_PAD).flatMap((binding) =>
      'button' in binding ? [] : [binding.x, binding.y],
    );
    for (const bindings of [
      codes,
      axes,
      buttons.map((b) => b.button),
      buttons.map((b) => b.name),
    ]) {
      expect([...new Set<string | number>(bindings)]).toEqual(bindings);
    }
  });

  it('keeps reset on R and offers U / D-pad right to reload and D-pad left to level only on the F-35B', () => {
    expect(flightShortcuts(true, 'stovl')).toContainEqual(['U', 'keys.reloadWeapon']);
    expect(flightShortcuts(true, 'airdrop')).not.toContainEqual(['U', 'keys.reloadWeapon']);
    expect(gamepadShortcuts(true, 'stovl')).toContainEqual(['LB RB', 'keys.rudder']);
    expect(gamepadShortcuts(true, 'stovl')).toContainEqual(['D-pad ←', 'keys.level']);
    expect(gamepadShortcuts(true, 'stovl')).toContainEqual(['D-pad →', 'keys.reloadWeapon']);
    expect(gamepadShortcuts(true, 'airdrop')).toContainEqual(['LB RB / ← →', 'keys.rudder']);
    expect(gamepadShortcuts(true, 'airdrop')).not.toContainEqual(['D-pad ←', 'keys.level']);
    expect(gamepadShortcuts(true, 'airdrop')).not.toContainEqual(['D-pad →', 'keys.reloadWeapon']);
    expect(appShortcuts()).toContainEqual(['R', 'flight.reset']);
  });

  it('only advertises an action on equipped aircraft', () => {
    for (const binding of [flightShortcuts, gamepadShortcuts]) {
      expect(binding(true)).not.toEqual(
        expect.arrayContaining([expect.arrayContaining(['action.airdrop'])]),
      );
    }
    expect(flightShortcuts(true, 'stovl')).toContainEqual(['J', 'keys.fire']);
    expect(gamepadShortcuts(true, 'stovl')).toContainEqual(['A', 'keys.fire']);
    expect(flightShortcuts(true, 'stovl')).toContainEqual(['I', 'keys.cycleWeapon']);
    expect(gamepadShortcuts(true, 'stovl')).toContainEqual(['D-pad ↑', 'keys.cycleWeapon']);
    expect(gamepadShortcuts(true, 'stovl')).not.toContainEqual(['D-pad ↑', 'flight.auto']);
    expect(gamepadShortcuts(true, 'airdrop')).toContainEqual(['D-pad ↑', 'flight.auto']);
    expect(flightShortcuts(true)).not.toContainEqual(['I', 'keys.cycleWeapon']);
    expect(flightShortcuts(true, 'airdrop')).not.toContainEqual(['J', 'keys.fire']);
    expect(flightShortcuts(true, 'airdrop')).toContainEqual(['V', 'action.airdrop']);
    expect(gamepadShortcuts(true, 'airdrop')).toContainEqual(['D-pad ↓', 'action.airdrop']);
  });

  it.each(['README.md', 'README.zh-CN.md'])(
    'pairs the same keyboard and controller actions in %s',
    (file) => {
      const rows = readFileSync(file, 'utf8')
        .replaceAll(/<\/?kbd>|`|\*|\/|\|/g, ' ')
        .split('\n')
        .map((line) => ` ${line.replaceAll(/\s+/g, ' ')} `);
      const controller = new Map<string, string>(
        gamepadShortcuts(true, 'airdrop').map(([key, action]) => [action, key]),
      );
      for (const [keyboard, action] of flightShortcuts(true, 'airdrop')) {
        const keys = [keyboard, controller.get(action)]
          .filter(Boolean)
          .join(' ')
          .replaceAll(' / ', ' ');
        expect(
          rows.some((row) => row.includes(` ${keys} `)),
          `Missing ${action} (${keys})`,
        ).toBe(true);
      }
    },
  );
});
