import { Euler, Quaternion, Vector3 } from 'three/webgpu';
import { joint } from './model';
import { distributeTwist, limb } from './limb';
import type { Model, Seat } from './index';

import { digits } from './biped-joints';

type Flexion = readonly [number, number, number];
export interface Grasp {
  fingers: readonly [Flexion, Flexion, Flexion, Flexion];
  thumb: readonly [number, number, number, number, number];
}

export function biped(model: Model) {
  const pelvis = joint(model, 'Pelvis');
  const spine = joint(model, 'Spine');
  const chest = joint(model, 'Chest');
  const nape = joint(model, 'Nape'),
    helmet = joint(model, 'Helmet');
  const frame = joint(model, 'Root');
  const standing = pelvis.position.clone();
  const sides = (['L', 'R'] as const).map((side, index) => {
    const bone = (name: string) => joint(model, name + side);
    const sign = index * 2 - 1;
    const clavicle = bone('Clavicle');
    const hip = bone('Hip'),
      kneeJoint = bone('Knee'),
      elbowJoint = bone('Elbow');
    const forearm = distributeTwist(bone('Forearm'), bone('Wrist'), 0.62);
    const arm = limb(frame, bone('Arm'), elbowJoint, bone('Wrist'), bone('Palm'), {
      minimumBend: 0.09,
      protractionRad: 0.34,
      maximumBend: 2.61,
      hingeSign: 1,
    });
    const leg = limb(frame, hip, kneeJoint, bone('Ankle'), bone('Foot'), {
      minimumBend: 0.075,
      maximumBend: 2.57,
      hingeSign: -1,
    });
    const elbow = new Vector3(sign * 0.385, -0.7, -1);
    const knee = new Vector3(sign * 0.43, 1, 0.135);
    const shoe = new Quaternion().setFromEuler(new Euler(0.078, 0, -sign * 0.13, 'ZXY'));
    const thigh = bone('SeatFold'),
      pad = bone('Kneecap'),
      cuff = bone('ElbowFold');
    const fingers = digits.map(
      (name) => [bone(name + '1'), bone(name + '2'), bone(name + '3')] as const,
    );
    function grasp(hold?: Grasp, open = 0) {
      for (const [i, [base, middle, end]] of fingers.entries()) {
        if (i === 4) {
          const [a, b, c, d, e] = hold?.thumb ?? [-0.1, 0.1, 0.12, -0.21, -0.1];
          base.rotation.set(
            a + (0.65 - a) * open,
            sign * (b - 0.36 * open),
            sign * (c - 0.17 * open),
          );
          middle.rotation.x = d + (-0.065 - d) * open;
          end.rotation.x = e + (-0.035 - e) * open;
        } else {
          const [a, b, c] = hold?.fingers[i] ?? [0.13 + 0.02 * (3 - i), 0.24, 0.16];
          base.rotation.x = (i - 1.55) * 0.139 * open;
          base.rotation.y = sign * (a + (0.051 - a) * open);
          middle.rotation.y = sign * (b + (0.078 - b) * open);
          end.rotation.y = sign * (c + (0.057 - c) * open);
        }
      }
    }
    return {
      sign,
      side,
      clavicle,
      arm,
      leg,
      elbow,
      knee,
      grasp,
      mount(seat: Seat, rightHand = seat.rightGrip) {
        arm.pin(index === 0 ? seat.leftGrip : rightHand, null, elbow);
        leg.pin(index === 0 ? seat.leftStep : seat.rightStep, shoe, knee);
        forearm();
        thigh.quaternion.identity().slerp(hip.quaternion, 0.57);
        pad.quaternion.identity().slerp(kneeJoint.quaternion, 0.51);
        cuff.quaternion.identity().slerp(elbowJoint.quaternion, 0.5);
      },
    };
  });
  const rest = [...model.byName.values()]
    .filter((node) => node.type === 'Bone')
    .map((bone) => ({
      bone,
      orientation: bone.quaternion.clone(),
      position: bone.position.clone(),
    }));
  function stand() {
    for (const { bone, orientation, position } of rest) {
      bone.position.copy(position);
      bone.quaternion.copy(orientation);
    }
    for (const side of sides) side.grasp();
  }
  return { pelvis, spine, chest, nape, helmet, standing, sides, stand };
}
