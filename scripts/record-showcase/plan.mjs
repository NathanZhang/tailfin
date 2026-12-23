const between = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const positive = (v) => Number.isFinite(v) && v > 0;
const id = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(v);
const flag = (v) => typeof v === 'boolean';
const lens = (v) => v === 6 || v === 7;
const fraction = between(0, 1);
const point = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
const angle = between(-360, 360);

function validate(test, path, message = 'invalid value') {
  if (!test) throw new Error(`Invalid flight plan at ${path}: ${message}`);
}

function record(value, fields, path) {
  validate(value && typeof value === 'object' && !Array.isArray(value), path, 'expected an object');
  for (const key of Object.keys(value)) {
    validate(Object.hasOwn(fields, key), path + '.' + key, 'unknown field');
    validate(fields[key](value[key]), path + '.' + key);
  }
}
function location(v) {
  record(
    v,
    {
      label: (text) => typeof text === 'string' && Boolean(text.trim()),
      lat: between(-85, 85),
      lon: between(-180, 180),
      headingDeg: angle,
      recommendedAltM: between(4000, 12000),
      exactAltitude: flag,
    },
    'teleportToLocation',
  );
  return ['label', 'lat', 'lon'].every((k) => Object.hasOwn(v, k));
}
const oneOf =
  (...choices) =>
  (v) =>
    choices.includes(v);
const commands = {
  reset: [[]],
  setAircraft: [[id]],
  setRider: [[id, (v) => v === null || id(v)]],
  setLivery: [[id, id]],
  triggerAircraftAction: [[]],
  wave: [[]],
  setActionCamera: [[flag]],
  overfly: [[id], [id, lens]],
  setRegion: [[oneOf('swiss-alps', 'norwegian-fjords', 'sf-bay', 'open-ocean')]],
  teleportToLocation: [[location]],
  setTimeOfDay: [[between(-12, 65)], [between(-12, 65), angle]],
  setWeather: [
    [
      oneOf(
        'sky-clear',
        'golden-cumulus',
        'clear-alpine',
        'overcast-rain',
        'thunderstorm',
        'imc-storm',
      ),
    ],
  ],
  setCloudCoverage: [[fraction]],
  setAutopilot: [[flag]],
  setFlaps: [[fraction]],
  setTargetAltitude: [[between(4000, 12000)]],
  setCockpitLook: [[angle, angle]],
};
const shot = (v) => Number.isInteger(v) && v >= 1 && v <= 7;
const planFields = { initialShot: shot, duration: positive, cues: Array.isArray };
const cueFields = {
  at: between(0, Number.MAX_SAFE_INTEGER),
  duration: positive,
  hold: oneOf('A', 'D', 'W', 'S', 'Q', 'E', 'L', 'Shift+W', 'Shift+S'),
  shot,
  spanMeters: between(920, 28000),
  call: (name) => typeof name === 'string' && Object.hasOwn(commands, name),
  args: Array.isArray,
  orbit: point,
  pan: point,
  zoom: Number.isFinite,
  easing: oneOf('linear', 'smoothstep'),
  timeScale: positive,
};

export function parsePlan(input, duration) {
  record(input, planFields, 'plan');
  const result = { initialShot: 1, duration: 15, cues: [], ...input };
  if (duration !== undefined && duration !== null) result.duration = duration;
  validate(positive(result.duration), 'duration', 'expected seconds greater than zero');
  result.cues.forEach((cue, i) => {
    const path = `cues[${i}]`;
    record(cue, cueFields, path);
    validate(
      ['shot', 'call', 'orbit', 'pan', 'zoom', 'spanMeters', 'timeScale', 'hold'].some((field) =>
        Object.hasOwn(cue, field),
      ),
      path,
      'missing action',
    );
    validate(!(cue.orbit && cue.pan), path, 'use separate drags to orbit and pan');
    if (cue.hold !== undefined)
      validate(cue.duration !== undefined, path + '.duration', 'missing hold duration');
    if (cue.call === undefined) {
      validate(cue.args === undefined, path + '.args', 'missing call');
      return;
    }
    const args = cue.args ?? [];
    validate(
      commands[cue.call].some(
        (signature) =>
          signature.length === args.length && signature.every((check, n) => check(args[n])),
      ),
      path + '.args',
      'unexpected arguments for ' + cue.call,
    );
  });
  return result;
}
