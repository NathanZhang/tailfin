import { Vector2, Vector4, type Vector3 } from 'three/webgpu';

export function createCloudWindow(side: number, spacing: number) {
  const span = side * spacing;
  const snap = spacing * 16;
  const center = new Vector2();
  const origin = new Vector2();
  const wrap = new Vector2();
  const keepField = new Vector4();
  const keepLight = new Vector4();
  let ready = false;

  function move(
    x: number,
    z: number,
    resetField: boolean,
    resetLight: boolean,
    light: Vector3,
    depth: number,
  ) {
    const cx = Math.round(x / snap) * snap;
    const cz = Math.round(z / snap) * snap;
    const dx = (cx - center.x) / span;
    const dz = (cz - center.y) / span;
    const field = resetField || !ready || dx !== 0 || dz !== 0;
    if (field) {
      center.set(cx, cz);
      wrap.set((cx % span) / span, (cz % span) / span);
      origin.set(cx - (cx % span), cz - (cz % span));
    }
    if (!ready || resetField || Math.abs(dx) >= 1 || Math.abs(dz) >= 1) {
      keepField.set(0, 0, 0, 0);
    } else {
      keepField.set(Math.max(0, -dx), Math.max(0, -dz), Math.min(1, 1 - dx), Math.min(1, 1 - dz));
    }

    if (resetLight || !ready || resetField) {
      keepLight.set(0, 0, 0, 0);
    } else if (field) {
      const guard = 0.03 + Math.max(1 / side, 720 / span);
      const length = Math.min(21000, depth / Math.max(0.001, light.y)) / span;
      keepLight.copy(keepField);
      if (dx !== 0) {
        keepLight.x += guard + Math.max(0, -light.x * length);
        keepLight.z -= guard + Math.max(0, light.x * length);
      }
      if (dz !== 0) {
        keepLight.y += guard + Math.max(0, -light.z * length);
        keepLight.w -= guard + Math.max(0, light.z * length);
      }
    }
    ready = true;
    return field;
  }
  return { center, origin, wrap, keepField, keepLight, move };
}
