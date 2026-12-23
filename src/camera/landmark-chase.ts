import * as THREE from 'three/webgpu';

export function createLandmarkChase() {
  const local = new THREE.Vector3();
  const forward = new THREE.Vector3(0, 0, -1);
  const rotation = new THREE.Quaternion();
  return function compose(
    camera: THREE.PerspectiveCamera,
    span: number,
    fov: number,
    horizontal: number,
    vertical: number,
  ) {
    const distance = Math.max(1, camera.focus);
    const height = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    const width = height * camera.aspect;
    const portrait = THREE.MathUtils.smoothstep(camera.aspect, 0.76, 1.45);
    const framing = THREE.MathUtils.lerp(0.405, 0.33, portrait);
    const depth = Math.min(0.74 * distance, span / (2 * framing * Math.min(width, height * 1.95)));
    const x = THREE.MathUtils.clamp(-0.435 * portrait + horizontal, -0.52, 0.52);
    const y = THREE.MathUtils.clamp(-0.46 + 0.23 * portrait + vertical, -0.53, 0.53);
    const ax = x * width,
      ay = y * height;
    const tx = -0.61 * ax,
      ty = -0.58 * ay;

    const dx = (tx - ax) * depth,
      dy = (ty - ay) * depth;
    const a = 1 + tx * tx + ty * ty;
    const b = tx * dx + ty * dy;
    const c = dx * dx + dy * dy - distance * distance;
    const gap = (Math.sqrt(Math.max(0, b * b - a * c)) - b) / a;
    local.set(dx + tx * gap, dy + ty * gap, -gap).normalize();
    rotation.setFromUnitVectors(local, forward);
    camera.quaternion.multiply(rotation);
    camera.position.sub(
      local.set(ax * depth, ay * depth, -depth).applyQuaternion(camera.quaternion),
    );
    camera.focus = depth + gap;
  };
}
