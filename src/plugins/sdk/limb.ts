import { MathUtils, Matrix4, Quaternion, Vector3, type Bone, type Object3D } from 'three/webgpu';

interface Limits {
  minimumBend: number;
  maximumBend: number;
  hingeSign: 1 | -1;
  protractionRad?: number;
}

export function limb(
  frame: Object3D,
  upper: Bone,
  hinge: Bone,
  end: Bone,
  contact: Bone,
  { minimumBend, maximumBend, hingeSign, protractionRad = 0 }: Limits,
) {
  if (hinge.parent !== upper || end.parent !== hinge || contact.parent !== end)
    throw new Error('Disconnected limb at ' + hinge.name);
  const a = hinge.position.length(),
    b = end.position.length();
  if (Math.min(a, b) < 1e-5) throw new Error('Zero-length limb at ' + hinge.name);
  const range = (angle: number) => Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(angle));
  const min = range(maximumBend),
    max = range(minimumBend);
  const collar = upper.position.length();
  const startAxis = hinge.position.clone().normalize();
  const endAxis = end.position.clone().normalize();
  const hingeAxis = new Vector3(hingeSign, 0, 0);
  hingeAxis.addScaledVector(startAxis, -hingeAxis.dot(startAxis)).normalize();

  const local = new Matrix4(),
    rotation = new Matrix4();
  const toParent = new Quaternion(),
    inverse = new Quaternion(),
    roll = new Quaternion();
  const line = new Vector3(),
    pole = new Vector3(),
    midpoint = new Vector3();
  const target = new Vector3(),
    offset = new Vector3();
  const normal = new Vector3(),
    axis = new Vector3(),
    cross = new Vector3();
  const previous = new Vector3(0, hingeSign === 1 ? -1 : 1, 0);

  function reach(goal: Vector3, orientation: Quaternion, bend: Vector3) {
    const parent = upper.parent!;
    parent.updateWorldMatrix(true, false);
    local.copy(parent.matrixWorld).invert().multiply(frame.matrixWorld);
    toParent.setFromRotationMatrix(rotation.extractRotation(local));
    offset.copy(contact.position).applyQuaternion(orientation);
    line.copy(goal).sub(offset).applyMatrix4(local).sub(upper.position);
    let distance = line.length();
    if (protractionRad && distance > max - 0.034 && collar > 1e-6) {
      const wrist = midpoint.copy(line).add(upper.position);
      const radius = wrist.length();
      const beyond = distance - max;
      const travel = beyond < 0 ? (beyond + 0.034) ** 2 / 0.068 : beyond + 0.017;
      const span = distance - travel;
      const cosine = (collar * collar + radius * radius - span * span) / (2 * collar * radius);
      const swing = upper.position.angleTo(wrist) - Math.acos(MathUtils.clamp(cosine, -1, 1));
      axis.crossVectors(upper.position, wrist);
      if (swing > 0 && axis.lengthSq() > 1e-12) {
        roll.setFromAxisAngle(axis.normalize(), Math.min(protractionRad, swing));
        parent.quaternion.multiply(roll);
        toParent.premultiply(roll.invert());
        line.copy(wrist).applyQuaternion(roll).sub(upper.position);
        distance = line.length();
      }
    }
    if (distance < 1e-7) line.copy(startAxis);
    else line.divideScalar(distance);
    const span = MathUtils.clamp(distance, min, max);
    const along = (a * a - b * b + span * span) / (2 * span);
    const across = Math.sqrt(Math.max(0, a * a - along * along));

    pole.copy(bend).applyQuaternion(toParent);
    pole.addScaledVector(line, -line.dot(pole));
    if (pole.lengthSq() < 1e-6) {
      pole.copy(previous).addScaledVector(line, -line.dot(previous));
      if (pole.lengthSq() < 1e-6) {
        pole.set(0, 0, 0).setComponent(Math.abs(line.x) < 0.85 ? 0 : 1, 1);
        pole.addScaledVector(line, -line.dot(pole));
      }
    }
    previous.copy(pole.normalize());
    midpoint.copy(line).multiplyScalar(along).addScaledVector(pole, across);
    line.multiplyScalar(span).sub(midpoint).normalize();
    normal.crossVectors(midpoint.normalize(), line).normalize();
    upper.quaternion.setFromUnitVectors(startAxis, midpoint);
    axis.copy(hingeAxis).applyQuaternion(upper.quaternion);
    const twist = Math.atan2(midpoint.dot(cross.crossVectors(axis, normal)), axis.dot(normal));
    upper.quaternion.premultiply(roll.setFromAxisAngle(midpoint, twist));
    inverse.copy(upper.quaternion).invert();
    hinge.quaternion.setFromUnitVectors(endAxis, line.applyQuaternion(inverse));
    end.quaternion.copy(toParent).multiply(orientation).premultiply(inverse);
    end.quaternion.premultiply(inverse.copy(hinge.quaternion).invert());
    return Math.abs(span - distance);
  }
  const grip = new Quaternion();
  function pin(anchor: Object3D, orientation: Quaternion | null, bend: Vector3) {
    anchor.getWorldPosition(target);
    frame.worldToLocal(target);
    if (!orientation) {
      frame.getWorldQuaternion(grip).invert();
      grip.multiply(anchor.getWorldQuaternion(roll));
    }
    return reach(target, orientation ?? grip, bend);
  }

  return { reach, pin };
}

export function distributeTwist(helper: Bone, end: Bone, share: number) {
  const axis = end.position.clone().normalize();
  const twist = new Quaternion();
  return () => {
    const { x, y, z, w } = end.quaternion;
    const s = axis.x * x + axis.y * y + axis.z * z;
    twist.set(axis.x * s, axis.y * s, axis.z * s, w).normalize();
    helper.quaternion.identity().slerp(twist, share);
  };
}
