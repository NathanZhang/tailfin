import type { RiderSpec } from '@/plugins/sdk';
import { bipedJoints } from '@/plugins/sdk/biped-joints';

const builtins = {
  pilot: {
    name: {
      en: 'Fighter pilot',
      'zh-CN': '战斗机飞行员',
      'zh-TW': '戰鬥機飛行員',
      de: 'Kampfpilot',
      es: 'Piloto de caza',
      fr: 'Pilote de chasse',
      it: 'Pilota da caccia',
      ja: '戦闘機パイロット',
      ko: '전투기 조종사',
      nl: 'Gevechtspiloot',
      pl: 'Pilot myśliwca',
      'pt-BR': 'Piloto de caça',
      ru: 'Лётчик-истребитель',
    },
    seats: ['astride', 'cockpit'],
    assets: {
      model: 'riders/pilot/pilot.glb',
      requiredNodes: [
        ...bipedJoints,
        'MaskPort',
        'MaskGuide',
        'VestPort',
        'VestGuide',
        ...Array.from({ length: 11 }, (_, i) => 'Hose' + i),
      ],
    },
    load: () => import('./pilot'),
  },
  robot: {
    name: {
      en: 'Kite · Robot',
      'zh-CN': 'Kite 机器人',
      'zh-TW': 'Kite 機器人',
      de: 'Kite · Roboter',
      es: 'Kite · Robot',
      fr: 'Kite · Robot',
      it: 'Kite · Robot',
      ja: 'Kite ロボット',
      ko: 'Kite 로봇',
      nl: 'Kite · Robot',
      pl: 'Kite · Robot',
      'pt-BR': 'Kite · Robô',
      ru: 'Kite · Робот',
    },
    seats: ['cockpit', 'astride'],
    assets: { model: 'riders/robot/robot.glb', requiredNodes: bipedJoints },
    load: () => import('./robot'),
  },
} as const satisfies Record<string, RiderSpec>;

export function composeRiders<const Extra extends string>(
  plugins: Readonly<Record<Extra, RiderSpec>>,
) {
  for (const id of Object.keys(plugins)) {
    if (Object.hasOwn(builtins, id)) throw new Error('Duplicate rider ' + id);
  }
  return Object.freeze({ ...builtins, ...plugins }) as Readonly<
    Record<keyof typeof builtins | Extra, RiderSpec>
  >;
}
