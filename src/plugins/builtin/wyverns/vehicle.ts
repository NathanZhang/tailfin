import { Group } from 'three/webgpu';
import { joint, prepareSkin } from '@/plugins/sdk/model';
import type { Vehicle, VehicleContext } from '@/plugins/sdk';
import { createBreath } from './breath';
import { bridle } from './reins';
import { bindLivery } from './scales';
import { bindWyvern } from './rig';
import { ADULT_SCALE } from './proportions';

export function createVehicle(context: VehicleContext): Vehicle {
  const root = new Group();
  const { model } = context;
  const exterior = model.scene;
  root.add(exterior);
  prepareSkin(exterior);
  const anchor = new Group();
  anchor.rotation.x = Math.PI / 2;
  joint(model, 'Seat').add(anchor);
  const eye = new Group();
  eye.position.set(0, 0.793, -0.138);
  anchor.add(eye);
  const focus = new Group();
  focus.position.set(0, -1.273, 0.592).multiplyScalar(ADULT_SCALE);
  joint(model, 'Mouth').add(focus);
  const breathe = createBreath(context);
  const { pose, motion } = bindWyvern(model);
  const { update, ...hands } = bridle(model, motion);
  return {
    root,
    exterior,
    bindLivery,
    seat: {
      anchor,
      motion,
      ...hands,
      leftStep: joint(model, 'StepL'),
      rightStep: joint(model, 'StepR'),
    },
    eye,
    soloPortrait: { focus, distanceM: 10.98 * ADULT_SCALE },
    sound: breathe.sound,
    action: breathe.action,
    animate(frame) {
      const { inhale, open } = breathe.advance(frame);
      pose(frame, inhale, open);
      update(frame);
    },
  };
}
