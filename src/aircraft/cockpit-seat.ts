import { Object3D } from 'three/webgpu';
import type { Seat } from '@/plugins/sdk';

type XYZ = readonly [number, number, number];
interface Contact {
  readonly control?: string;
  readonly at: XYZ;
  readonly tilt?: XYZ;
}

interface FlightDeck {
  readonly cushion: XYZ;
  readonly left: Contact;
  readonly right: Contact;
  readonly pedal: XYZ;
  readonly lean?: number;
  readonly scale?: number;
}

const palmDown = [0, 0, Math.PI / 2] as const;
const stations = {
  cirrus: {
    cushion: [-0.015, -0.648, -0.071],
    scale: 0.885,
    left: { control: 'Yoke_L', at: [0.043, 0.014, 0.142], tilt: [-0.24, 0, -0.436] },
    right: { control: 'Throttle_Lever', at: [0, 0.129, -0.025], tilt: palmDown },
    pedal: [0.127, -0.952, -0.668],
  },
  airbus: {
    cushion: [-0.026, -0.85, 0.009],
    left: { at: [-0.585, -0.304, -0.404], tilt: [0.168, -0.3, 0] },
    right: { at: [0.487, -0.528, -0.263], tilt: palmDown },
    pedal: [0.151, -1.217, -0.701],
  },
  globemaster: {
    cushion: [0, -0.794, -0.089],
    lean: 0.181,
    left: { control: 'ColumnL', at: [0, 0.602, 0.164], tilt: [-0.023, 0.29, 0] },
    right: { control: 'ThrustLevers', at: [-0.059, 0.189, 0.029], tilt: palmDown },
    pedal: [0.153, -1.176, -0.782],
  },
  mriya: {
    cushion: [-0.006, -0.853, -0.045],
    left: { control: 'ColumnL', at: [-0.202, 0.134, 0.029], tilt: [0.256, 0, -0.06] },
    right: { control: 'ColumnL', at: [0.202, 0.134, 0.029], tilt: [0.256, 0, 0.06] },
    pedal: [0.158, -1.211, -0.779],
  },
} as const satisfies Record<string, FlightDeck>;

export function cockpitSeat(root: Object3D, profile: keyof typeof stations): Seat {
  const fit: FlightDeck = stations[profile];
  function contact({ control = 'Pilot_Eye_Anchor', at, tilt }: Contact) {
    const parent = root.getObjectByName(control);
    if (!parent) throw new Error('Missing flight deck control ' + control);
    const target = new Object3D();
    target.position.fromArray(at);
    if (tilt) target.rotation.set(...tilt, 'ZXY');
    parent.add(target);
    return target;
  }
  const anchor = contact({ at: fit.cushion });
  anchor.scale.setScalar(fit.scale ?? 1);
  const [x, y, z] = fit.pedal;
  return {
    anchor,
    fixedSightline: true,
    ...(fit.lean && { forwardLeanRad: fit.lean }),
    leftGrip: contact(fit.left),
    rightGrip: contact(fit.right),
    leftStep: contact({ at: [fit.cushion[0] - x, y, z] }),
    rightStep: contact({ at: [fit.cushion[0] + x, y, z] }),
  };
}
