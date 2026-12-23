export const digits = ['Little', 'Ring', 'Middle', 'Index', 'Thumb'] as const;
export const bipedJoints = [
  'Pelvis',
  'Root',
  'Spine',
  'Chest',
  'Nape',
  'Helmet',
  ...['L', 'R'].flatMap((side) =>
    [
      'Clavicle',
      'Arm',
      'Elbow',
      'ElbowFold',
      'Forearm',
      'Wrist',
      'Palm',
      'Hip',
      'SeatFold',
      'Knee',
      'Kneecap',
      'Ankle',
      'Foot',
      ...digits.flatMap((name) => [1, 2, 3].map((index) => name + index)),
    ].map((bone) => bone + side),
  ),
] as const;
