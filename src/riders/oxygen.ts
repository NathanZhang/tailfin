import { Matrix3, Vector3 } from 'three/webgpu';
import type { Model } from '@/plugins/sdk';
import { joint } from '@/plugins/sdk/model';
import { spring } from '@/plugins/sdk/spring';

export function oxygen(model: Model) {
  const chest = joint(model, 'Chest'),
    mask = joint(model, 'MaskPort'),
    guide = joint(model, 'MaskGuide');
  const vest = joint(model, 'VestPort').position;
  const portAxis = vest.clone().sub(joint(model, 'VestGuide').position).normalize();
  const maskAxis = new Vector3(),
    gap = new Vector3();
  const nodes = Array.from({ length: 11 }, (_, i) => joint(model, 'Hose' + i));
  const last = nodes.length - 1;
  const axis = new Vector3(),
    sway = new Vector3();
  const nominal = nodes.map((_, i) =>
    nodes[Math.min(i + 1, last)]!.position.clone()
      .sub(nodes[Math.max(0, i - 1)]!.position)
      .normalize(),
  );
  const trail = spring(9.5),
    settle = spring(13);
  const rod = nodes.slice(0, -1).map((node, i) => ({
    direction: new Vector3(),
    length: node.position.distanceTo(nodes[i + 1]!.position),
    freedom: i === 0 || i === last - 1 ? 0.305 : 1,
  }));
  const residual = new Vector3(),
    gradient = new Matrix3();
  const smooth = rod.map(() => new Vector3());
  const end = nodes[0]!.position;

  function constrain() {
    residual.copy(gap);
    let xx = 0,
      yy = 0,
      zz = 0,
      xy = 0,
      yz = 0,
      zx = 0;
    for (const { direction, length, freedom } of rod) {
      const { x, y, z } = direction;
      residual.addScaledVector(direction, -length);
      const m = length * freedom;
      xx += m * (1 - x * x);
      yy += m * (1 - y * y);
      zz += m * (1 - z * z);
      xy -= m * x * y;
      yz -= m * y * z;
      zx -= m * z * x;
    }
    if (residual.lengthSq() < 1e-14) return false;
    gradient.set(xx, xy, zx, xy, yy, yz, zx, yz, zz).invert();
    residual.applyMatrix3(gradient).clampLength(0, 0.8);
    for (const { direction, freedom } of rod)
      direction.addScaledVector(residual, freedom).normalize();
    return true;
  }

  return (dt: number, snap: boolean, turn: number, load: number) => {
    chest.worldToLocal(mask.getWorldPosition(end));
    chest.worldToLocal(guide.getWorldPosition(maskAxis)).sub(end).normalize();
    gap.subVectors(vest, end);
    sway.set(-0.12 + 0.075 * trail(-turn, dt, snap), 0.71, -0.174 - 0.083 * settle(load, dt, snap));
    axis.copy(gap).normalize();
    for (const [i, { direction }] of rod.entries()) {
      const t = i / (last - 1);
      const wave = Math.sin(t * Math.PI);
      direction
        .copy(maskAxis)
        .multiplyScalar((1 - t) ** 3)
        .addScaledVector(portAxis, t ** 3)
        .addScaledVector(axis, wave * 0.615)
        .addScaledVector(sway, Math.sin(t * 2 * Math.PI))
        .normalize();
    }
    for (let round = 0; round < 5; round++) {
      for (let i = 1; i < last - 1; i++)
        smooth[i]!.addVectors(rod[i - 1]!.direction, rod[i + 1]!.direction).multiplyScalar(0.5);
      for (let i = 1; i < last - 1; i++) rod[i]!.direction.lerp(smooth[i]!, 0.57).normalize();
      for (let j = 0; j < 6; j++) if (!constrain()) break;
    }
    for (let i = 1; i < last; i++) {
      const { direction, length } = rod[i - 1]!;
      nodes[i]!.position.copy(nodes[i - 1]!.position).addScaledVector(direction, length);
    }
    nodes[last]!.position.copy(vest);
    for (const [i, node] of nodes.entries()) {
      axis.subVectors(nodes[Math.min(i + 1, last)]!.position, nodes[Math.max(0, i - 1)]!.position);
      node.quaternion.setFromUnitVectors(nominal[i]!, axis.normalize());
    }
  };
}
