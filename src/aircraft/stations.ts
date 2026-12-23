import type { Object3D } from 'three/webgpu';
import type { DisposableBag } from '@engine/core/disposable';
import { FLEET, type AircraftId } from '@/config/fleet.catalog';
import { createRiderSlot } from './riders';
import type { Airframe, AircraftEnvironment } from './runtime';

const stations = new WeakMap<Object3D, Pick<Airframe, 'eye' | 'soloPortrait' | 'riders'>>();

export function stationFor(root: Object3D) {
  return stations.get(root);
}

export function bindStation(
  id: AircraftId,
  frame: Airframe,
  lifetime: DisposableBag,
  reflectSky: AircraftEnvironment['reflectSky'],
): Airframe {
  const definition = FLEET[id].seat;
  if (frame.seat && !definition) throw new Error('Undeclared seat on ' + id);
  const eye = frame.eye ?? frame.root.getObjectByName('Pilot_Eye_Anchor');
  const { soloPortrait } = frame;
  let riders;
  if (definition?.enabled) {
    const { seat } = frame;
    if (
      !seat ||
      ![seat.anchor, seat.leftGrip, seat.rightGrip, seat.leftStep, seat.rightStep].every(
        (contact) => contact?.isObject3D,
      )
    ) {
      throw new Error('Missing seat contacts on ' + id);
    }
    seat.anchor.name ||= 'RiderSeat';
    seat.anchor.userData['tailfinSeat'] = true;
    riders = createRiderSlot(id, seat, lifetime, reflectSky);
  }
  if (riders || frame.eye || soloPortrait) {
    stations.set(frame.root, {
      ...(eye && { eye }),
      ...(riders && { riders }),
      ...(soloPortrait && { soloPortrait }),
    });
    lifetime.add(() => stations.delete(frame.root));
  }
  return riders ? { ...frame, riders } : frame;
}
