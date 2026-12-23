import {
  MathUtils,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera,
} from 'three/webgpu';

export function createCloudHistory() {
  const lastPosition = new Vector3();
  const rotation = new Quaternion();
  const lastRotation = new Quaternion();
  const lastTransform = new Matrix4();
  const previous = new Matrix4();
  const shift = new Matrix4();
  const position = new Vector3();
  const pendingWind = new Vector2();
  const lastFlow = new Vector4(0, 0, 0, 0);
  const step = {
    previous,
    wind: new Vector2(),
    flow: new Vector4(),
    motion: 0,
    valid: false,
    sample: 0,
  };
  let ready = false;

  function begin(camera: PerspectiveCamera, flow = lastFlow) {
    position.setFromMatrixPosition(camera.matrixWorld);
    rotation.setFromRotationMatrix(camera.matrixWorld);
    const turn = lastRotation.angleTo(rotation);
    step.valid = ready && position.distanceToSquared(lastPosition) <= 120 * 120 && turn <= 0.45;
    step.motion = step.valid ? MathUtils.clamp(turn / 0.09, 0, 1) : 0;
    step.wind.copy(pendingWind);
    step.flow.subVectors(flow, lastFlow);
    lastFlow.copy(flow);
    pendingWind.set(0, 0);
    previous.copy(lastTransform);
    lastTransform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!step.valid) {
      previous.copy(lastTransform);
      step.wind.set(0, 0);
      step.flow.set(0, 0, 0, 0);
    }
    lastPosition.copy(position);
    lastRotation.copy(rotation);
    ready = true;
    step.sample = (step.sample + 1) % 4096;
    return step;
  }

  return {
    begin,
    reset() {
      ready = false;
      step.sample = 0;
      pendingWind.set(0, 0);
    },
    advect(x: number, z: number) {
      pendingWind.x += x;
      pendingWind.y += z;
    },
    rebase(x: number, z: number) {
      lastPosition.x -= x;
      lastPosition.z -= z;
      lastTransform.multiply(shift.makeTranslation(x, 0, z));
    },
  };
}
