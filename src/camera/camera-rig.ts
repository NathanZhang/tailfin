import { clamp, damp, wrapAngleRad } from '@engine/core/math';
import * as THREE from 'three/webgpu';
import { resolveCamera, type CameraProfile } from '@/config/camera-profiles';
import { createLandmarkChase } from './landmark-chase';
import type { CameraMode, FlightView, SurveyTarget } from '@/contracts';

const DEG_TO_RAD = Math.PI / 180;
const COCKPIT_CAMERA_NEAR_CLIP = 0.08;
const EXTERNAL_CAMERA_NEAR_CLIP = 3.2;
const CAMERA_FAR_CLIP = 360000;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

export interface CameraRigUpdateInput {
  profile: CameraProfile;
  camera: THREE.PerspectiveCamera;
  cameraMode: CameraMode;
  dt: number;
  elapsed: number;
  turbScale: number;
  inCloud: number;
  aircraftPosition: THREE.Vector3;
  groundSpeedMps: number;
  clearanceM: number;
  aircraftQuaternion: THREE.Quaternion;
  pilotEyeLocal: THREE.Vector3;
  yawRad: number;
  pitchRad: number;
  bankRightRad: number;
  gLoadSmoothed: number;
  throttle: number;
  sampleTurbulence: (t: number, phase: number) => number;
  sampleElevation: (x: number, z: number) => number;
}

export interface CameraRigHandle {
  resetForRegion(yawRad: number, framed?: boolean, target?: SurveyTarget, view?: FlightView): void;
  shift(x: number, z: number): void;
  getView(mode: CameraMode, aircraft: THREE.Vector3): FlightView;
  onCameraModeChanged(mode: CameraMode, profile: CameraProfile): void;
  setCockpitLook(yawDeg: number, pitchDeg: number): void;
  applyPointerDrag(mode: CameraMode, dx: number, dy: number): void;
  applyWheelZoom(mode: CameraMode, deltaY: number): void;
  update(input: CameraRigUpdateInput): void;
}

export function createCameraRig(initialProfile: CameraProfile): CameraRigHandle {
  let orbitYawOffset = 0;
  let orbitPitchOffset = 0;
  let orbitZoomScale = 1.0;

  let cockpitYawRad = 0;
  let cockpitPitchRad = (initialProfile.cockpit?.pitchDeg ?? 0) * DEG_TO_RAD;
  let cockpitTargetYawRad = cockpitYawRad;
  let cockpitTargetPitchRad = cockpitPitchRad;

  let smoothChaseYaw = 0;
  let smoothChaseBank = 0;
  let lowPass = 0;
  let cameraInitialized = false;

  const smoothCamOffset = new THREE.Vector3();
  const smoothTargetOffset = new THREE.Vector3();
  const headInertiaLocal = new THREE.Vector3();

  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpVecC = new THREE.Vector3();
  const tmpQuatA = new THREE.Quaternion();
  let releaseAzimuth = 0;
  const tmpEulerA = new THREE.Euler(0, 0, 0, 'YXZ');

  let subject: SurveyTarget | undefined;
  let surveyHeight = 0;
  const composeChase = createLandmarkChase();
  function resetForRegion(
    yawRad: number,
    framed?: boolean,
    target?: SurveyTarget,
    view?: FlightView,
  ) {
    subject = view?.target ?? target;
    releaseAzimuth = 0;
    surveyHeight = subject?.elevation ?? 0;
    smoothChaseYaw = yawRad;
    smoothChaseBank = 0;
    orbitYawOffset = view?.yaw ?? (framed ? 0.315 : 0);
    orbitPitchOffset = view?.pitch ?? (framed ? 0.525 : 0);
    orbitZoomScale = view?.zoom ?? 1;
    if (view) {
      cockpitYawRad = cockpitTargetYawRad = view.yaw;
      cockpitPitchRad = cockpitTargetPitchRad = view.pitch;
    }
    cameraInitialized = false;
  }

  function onCameraModeChanged(mode: CameraMode, profile: CameraProfile): void {
    orbitYawOffset = 0;
    orbitPitchOffset = 0;
    orbitZoomScale = 1.0;
    if (mode === 'cockpit' && profile.cockpit) setCockpitLook(0, profile.cockpit.pitchDeg);
    cameraInitialized = false;
  }

  function setCockpitLook(yawDeg: number, pitchDeg: number): void {
    cockpitTargetYawRad = clamp(yawDeg, -78, 78) * DEG_TO_RAD;
    cockpitTargetPitchRad = clamp(pitchDeg, -34, 38) * DEG_TO_RAD;
    cockpitYawRad = cockpitTargetYawRad;
    cockpitPitchRad = cockpitTargetPitchRad;
  }

  function applyPointerDrag(mode: CameraMode, dx: number, dy: number): void {
    if (mode === 'cockpit') {
      cockpitTargetYawRad = clamp(
        cockpitTargetYawRad + dx * 0.0042,
        -78 * DEG_TO_RAD,
        78 * DEG_TO_RAD,
      );
      cockpitTargetPitchRad = clamp(
        cockpitTargetPitchRad - dy * 0.0036,
        -34 * DEG_TO_RAD,
        38 * DEG_TO_RAD,
      );
    } else if (mode === 'formation') {
      orbitYawOffset = clamp(orbitYawOffset + dx * 0.00165, -0.52, 0.955);
      orbitPitchOffset = clamp(orbitPitchOffset - dy * 0.0023, -0.3, 0.99);
    } else if (mode === 'survey') {
      const sensitivity = (subject?.fov ?? 26) * orbitZoomScale * 0.000021;
      orbitYawOffset = clamp(orbitYawOffset - dx * sensitivity, -1.85, 1.85);
      orbitPitchOffset = clamp(orbitPitchOffset + dy * sensitivity, -1.2, 1.2);
    } else {
      orbitYawOffset = wrapAngleRad(orbitYawOffset - dx * 0.0055);
      orbitPitchOffset = clamp(orbitPitchOffset + dy * 0.0042, -0.45, 0.85);
    }
  }

  function applyWheelZoom(mode: CameraMode, deltaY: number): void {
    if (mode === 'cockpit') return;
    const factor = Math.exp(deltaY * 0.0011);
    if (mode === 'survey' || mode === 'formation') {
      const fov = subject?.fov ?? 26;
      orbitZoomScale = clamp(orbitZoomScale * factor, 3.5 / fov, 57 / fov);
      return;
    }
    orbitZoomScale = clamp(orbitZoomScale * factor, 0.62, 2.15);
  }

  function update(input: CameraRigUpdateInput): void {
    const {
      camera,
      profile,
      dt,
      elapsed,
      turbScale,
      inCloud,
      aircraftPosition,
      aircraftQuaternion,
      pilotEyeLocal,
      yawRad,
      pitchRad,
      bankRightRad,
      gLoadSmoothed,
      throttle,
      sampleTurbulence,
      sampleElevation,
    } = input;

    const cameraMode = resolveCamera(profile, input.cameraMode);
    const { cockpit, wing, exterior } = profile;
    const snap = !cameraInitialized || dt <= 0;
    const dampRate = 6.5;

    tmpForward.set(0, 0, -1).applyQuaternion(aircraftQuaternion).normalize();
    tmpRight.set(1, 0, 0).applyQuaternion(aircraftQuaternion).normalize();
    tmpUp.set(0, 1, 0).applyQuaternion(aircraftQuaternion).normalize();

    if (cameraMode === 'cockpit' && cockpit) {
      cockpitYawRad = snap ? cockpitTargetYawRad : damp(cockpitYawRad, cockpitTargetYawRad, 14, dt);
      cockpitPitchRad = snap
        ? cockpitTargetPitchRad
        : damp(cockpitPitchRad, cockpitTargetPitchRad, 14, dt);

      const shakeAmp = (turbScale * 0.52 + inCloud * 0.44) * 0.0075;
      const gDip = clamp((gLoadSmoothed - 1.0) * -0.016, -0.022, 0.012);
      const targetHeadX = sampleTurbulence(elapsed * 2.1, 1.3) * shakeAmp;
      const targetHeadY = gDip + sampleTurbulence(elapsed * 2.4, 4.7) * shakeAmp;
      const targetHeadZ = clamp((throttle - 0.78) * 0.008, -0.008, 0.008);

      headInertiaLocal.x = snap ? targetHeadX : damp(headInertiaLocal.x, targetHeadX, 10, dt);
      headInertiaLocal.y = snap ? targetHeadY : damp(headInertiaLocal.y, targetHeadY, 10, dt);
      headInertiaLocal.z = snap ? targetHeadZ : damp(headInertiaLocal.z, targetHeadZ, 10, dt);

      tmpVecA
        .copy(pilotEyeLocal)
        .add(tmpVecB.fromArray(cockpit.eyeOffsetM))
        .add(headInertiaLocal)
        .applyQuaternion(aircraftQuaternion);
      camera.position.copy(aircraftPosition).add(tmpVecA);

      tmpEulerA.set(cockpitPitchRad, -cockpitYawRad, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);
      camera.quaternion.copy(aircraftQuaternion).multiply(tmpQuatA);

      const cockpitFov = cockpit.fov;
      if (
        Math.abs(camera.fov - cockpitFov) > 0.05 ||
        Math.abs(camera.near - COCKPIT_CAMERA_NEAR_CLIP) > 0.005 ||
        Math.abs(camera.far - CAMERA_FAR_CLIP) > 100
      ) {
        camera.fov = cockpitFov;
        camera.near = COCKPIT_CAMERA_NEAR_CLIP;
        camera.far = CAMERA_FAR_CLIP;
        camera.updateProjectionMatrix();
      }
      cameraInitialized = true;
      return;
    }

    if (cameraMode === 'survey' || cameraMode === 'formation') {
      camera.position.copy(aircraftPosition);
      const x = aircraftPosition.x,
        z = aircraftPosition.z;
      const range = subject ? Math.hypot(x - subject.x, z - subject.z) : Infinity;
      const release = THREE.MathUtils.smoothstep(range, 16_000, 23_000);
      const locked = release < 1;
      let distance = 0;
      let depression = 0;
      if (subject && locked) {
        const dx = subject.x - x,
          dz = subject.z - z;
        const altitude = subject.elevation ?? Math.max(0, sampleElevation(subject.x, subject.z));
        surveyHeight = snap ? altitude : damp(surveyHeight, altitude, 4.8, dt);
        tmpVecC.set(subject.x, surveyHeight - (dx * dx + dz * dz) / 12_742_000, subject.z);
        // A continuous roll through the nadir avoids a 180° flip on overflight.
        const ahead = -dx * Math.sin(yawRad) - dz * Math.cos(yawRad);
        const up =
          yawRad +
          Math.PI *
            THREE.MathUtils.smoothstep(-ahead, 0, Math.max(1450, aircraftPosition.y * 0.46));
        camera.up.set(-Math.sin(up), 0, -Math.cos(up));
        camera.up
          .lerp(
            WORLD_UP,
            THREE.MathUtils.smoothstep(
              cameraMode === 'formation' ? range : Math.max(Math.abs(ahead), range - 2000),
              aircraftPosition.y * (cameraMode === 'formation' ? 0.1 : 0.57),
              aircraftPosition.y * (cameraMode === 'formation' ? 0.44 : 1.1),
            ),
          )
          .normalize();
        camera.lookAt(tmpVecC);
        distance = camera.position.distanceTo(tmpVecC);
        depression = Math.atan2(aircraftPosition.y - tmpVecC.y, range);
        // Unwrap the signed azimuth so a target passing directly aft cannot
        // switch the direction of the release pan on adjacent frames.
        const heading = Math.atan2(-dx, -dz) - yawRad;
        releaseAzimuth =
          release > 0
            ? releaseAzimuth + wrapAngleRad(heading - releaseAzimuth)
            : wrapAngleRad(heading);
      }
      if (release > 0) {
        camera.up.copy(WORLD_UP);
        tmpEulerA.set(
          -THREE.MathUtils.lerp(depression, Math.atan(0.77), release),
          yawRad + releaseAzimuth * (1 - release),
          0,
          'YXZ',
        );
        camera.quaternion.setFromEuler(tmpEulerA);
      }
      camera.focus = THREE.MathUtils.lerp(
        distance,
        (Math.max(0, aircraftPosition.y - sampleElevation(x, z)) * Math.hypot(1, 0.77)) / 0.77,
        release,
      );
      const fov = clamp(
        THREE.MathUtils.lerp(subject?.fov ?? 26, 26, release) * orbitZoomScale,
        3.5,
        57,
      );
      const formation = cameraMode === 'formation';
      if (formation) {
        composeChase(camera, profile.formationSpanM, fov, orbitYawOffset, orbitPitchOffset);
      } else {
        camera.rotateY(orbitYawOffset);
        camera.rotateX(-orbitPitchOffset);
      }
      const near = formation ? EXTERNAL_CAMERA_NEAR_CLIP : 55;
      if (camera.fov !== fov || camera.near !== near) {
        camera.fov = fov;
        camera.near = near;
        camera.far = CAMERA_FAR_CLIP;
        camera.updateProjectionMatrix();
      }
      cameraInitialized = true;
      return;
    }

    let targetFov: number;
    let near = EXTERNAL_CAMERA_NEAR_CLIP;
    const desiredOffset = tmpVecA;
    const desiredTargetOffset = tmpVecB;

    if (cameraMode === 'chase') {
      // Show more nearby terrain in the periphery during a fast low pass.
      // Filter AGL changes from streamed terrain and hold the lens when paused.
      const speed = THREE.MathUtils.smoothstep(input.groundSpeedMps, 45, 300);
      const nearGround = 1 - THREE.MathUtils.smoothstep(input.clearanceM, 95, 600);
      const target = speed * nearGround;
      lowPass = cameraInitialized ? damp(lowPass, target, 2.4, dt) : target;
      targetFov = 46 + 10 * lowPass;
      const bankSway = Math.sin(bankRightRad);
      if (snap) {
        smoothChaseYaw = yawRad;
        smoothChaseBank = bankSway;
      } else {
        const yawDiff = wrapAngleRad(yawRad - smoothChaseYaw);
        smoothChaseYaw = wrapAngleRad(smoothChaseYaw + yawDiff * (1 - Math.exp(-4.2 * dt)));
        smoothChaseBank = damp(smoothChaseBank, bankSway, 4.2, dt);
      }

      tmpEulerA.set(
        pitchRad * 0.3,
        smoothChaseYaw + orbitYawOffset,
        -smoothChaseBank * 0.26,
        'YXZ',
      );
      tmpQuatA.setFromEuler(tmpEulerA);

      const baseLen = Math.hypot(5.6, 3.05, 14.2);
      const overhead = THREE.MathUtils.smoothstep(orbitPitchOffset, 0.06, 0.73);
      const baseDist = baseLen * orbitZoomScale * (1 + 0.105 * overhead);
      const baseAz = Math.atan2(-5.6, 14.2);
      const baseEl = clamp(
        Math.asin(3.05 / baseLen) + orbitPitchOffset + 0.065 * lowPass * (1 - overhead),
        -0.35,
        0.92,
      );

      const cosEl = Math.cos(baseEl);
      desiredOffset
        .set(
          Math.sin(baseAz) * cosEl * baseDist,
          Math.sin(baseEl) * baseDist,
          Math.cos(baseAz) * cosEl * baseDist,
        )
        .applyQuaternion(tmpQuatA);

      // Shorten the forward lead in a top-down orbit to keep the tail in frame.
      desiredTargetOffset
        .set(0.8 - overhead * 0.63, -0.55, -5.2 + overhead * 3.85)
        .applyQuaternion(tmpQuatA);
    } else if (cameraMode === 'wing' && wing) {
      const [x, y, z] = wing.eyeM;
      if (wing.kind === 'window') {
        near = 0.18;
        targetFov = clamp(wing.fov * orbitZoomScale, 34, 73);
        desiredOffset.set(x, y, z);
        const aim = wing.yawRad + clamp(orbitYawOffset, -1.14, 0.65);
        desiredTargetOffset.set(
          x - wing.reachM * Math.cos(aim),
          wing.targetHeightM - orbitPitchOffset * 16,
          z + wing.reachM * Math.sin(aim),
        );
      } else {
        targetFov = wing.fov;
        desiredOffset.set(x * orbitZoomScale, y + orbitPitchOffset * 2.2, z + orbitYawOffset * 2.6);
        desiredTargetOffset.fromArray(wing.targetM);
      }
      desiredOffset.applyQuaternion(aircraftQuaternion);
      desiredTargetOffset.applyQuaternion(aircraftQuaternion);
    } else if (cameraMode === 'airToAir') {
      targetFov = 34;
      const driftX = Math.sin(elapsed * 0.41) * 0.28;
      const driftY = Math.sin(elapsed * 0.57 + 1.1) * 0.16;
      const driftZ = Math.cos(elapsed * 0.33) * 0.24;

      tmpEulerA.set(0, yawRad + orbitYawOffset, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);

      desiredOffset
        .set(
          (8.2 + driftX) * orbitZoomScale,
          (1.72 + driftY + orbitPitchOffset * 4.2) * orbitZoomScale,
          (-11.1 + driftZ) * orbitZoomScale,
        )
        .applyQuaternion(tmpQuatA);

      desiredTargetOffset.set(-0.12, 0.06, 0.25).applyQuaternion(aircraftQuaternion);
    } else {
      targetFov = 54;
      tmpEulerA.set(0, yawRad + orbitYawOffset, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);

      desiredOffset
        .set(
          11.2 * orbitZoomScale,
          (4.9 + orbitPitchOffset * 6.5) * orbitZoomScale,
          20.6 * orbitZoomScale,
        )
        .applyQuaternion(tmpQuatA);

      desiredTargetOffset.set(-1.6, -4.6, -16.5).applyQuaternion(tmpQuatA);
    }

    if (cameraMode === 'chase' || cameraMode === 'airToAir' || cameraMode === 'valley') {
      desiredOffset.multiplyScalar(exterior[cameraMode].distance);
      desiredTargetOffset.multiplyScalar(exterior[cameraMode].lead);
    }
    if (snap) {
      smoothCamOffset.copy(desiredOffset);
      smoothTargetOffset.copy(desiredTargetOffset);
    } else {
      const offsetLambda = cameraMode === 'wing' || cameraMode === 'airToAir' ? 24 : dampRate * 1.4;
      const alpha = 1 - Math.exp(-offsetLambda * dt);
      smoothCamOffset.lerp(desiredOffset, alpha);
      smoothTargetOffset.lerp(desiredTargetOffset, alpha);
    }

    tmpVecC.copy(aircraftPosition).add(smoothCamOffset);
    const camGround = Math.max(0, sampleElevation(tmpVecC.x, tmpVecC.z));
    if (tmpVecC.y < camGround + 6.0) {
      tmpVecC.y = camGround + 6.0;
    }

    camera.position.copy(tmpVecC);
    if (cameraMode === 'wing') {
      camera.up.copy(tmpUp);
    } else {
      camera.up.copy(WORLD_UP);
    }
    tmpVecC.copy(aircraftPosition).add(smoothTargetOffset);
    camera.lookAt(tmpVecC);

    if (
      Math.abs(camera.fov - targetFov) > 0.001 ||
      Math.abs(camera.near - near) > 0.005 ||
      Math.abs(camera.far - CAMERA_FAR_CLIP) > 100
    ) {
      camera.fov = targetFov;
      camera.near = near;
      camera.far = CAMERA_FAR_CLIP;
      camera.updateProjectionMatrix();
    }
    cameraInitialized = true;
  }

  return {
    resetForRegion,
    shift(x, z) {
      if (subject) subject = { ...subject, x: subject.x - x, z: subject.z - z };
    },
    getView(mode, aircraft) {
      const inside = mode === 'cockpit';
      return {
        yaw: inside ? cockpitYawRad : orbitYawOffset,
        pitch: inside ? cockpitPitchRad : orbitPitchOffset,
        zoom: orbitZoomScale,
        ...(subject && {
          target: { ...subject, x: subject.x - aircraft.x, z: subject.z - aircraft.z },
        }),
      };
    },
    onCameraModeChanged,
    setCockpitLook,
    applyPointerDrag,
    applyWheelZoom,
    update,
  };
}
