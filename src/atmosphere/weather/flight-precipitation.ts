import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { cockpitView, FLEET } from '@/config/fleet.catalog';
import type { AtmosphereUpdateInput } from '@/contracts';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';
import {
  createCloudVaporVolume,
  createRainVolume,
  RAIN_BOX_XZ,
  RAIN_BOX_Y,
  RAIN_SCROLL_WRAP_MULT,
  VAPOR_BOX_X,
  VAPOR_BOX_Y,
  VAPOR_BOX_Z,
} from './precipitation';
import { createWindshieldRainState } from './windshield-rain';

export function createFlightPrecipitation(
  disposables: DisposableBag,
  group: THREE.Group,
  renderer: THREE.WebGPURenderer,
  uniforms: AtmosphereUniforms,
  rainIntensity: number,
) {
  const rainVolume = createRainVolume(disposables, uniforms);
  group.add(rainVolume.mesh);
  const windshieldRain = createWindshieldRainState(rainIntensity);

  const vaporVolume = createCloudVaporVolume(disposables, uniforms);
  group.add(vaporVolume.mesh);

  const _rainWorldVel = new THREE.Vector3();
  const _rainScroll = new THREE.Vector3();

  function shiftOrigin(shiftX: number, shiftZ: number) {
    // The rain and vapour particles use periodic boxes of different sizes.
    // Wrap their shared origin at common multiples without moving either grid.
    const particles = uniforms.uParticleOrigin.value;
    particles.set(
      (particles.x + shiftX) % (RAIN_BOX_XZ * VAPOR_BOX_X),
      (particles.y + shiftZ) % (RAIN_BOX_XZ * VAPOR_BOX_Z),
    );
  }
  function reset() {
    uniforms.uVaporScroll.value.set(0, 0, 0);
    uniforms.uParticleOrigin.value.set(0, 0);
    _rainScroll.set(0, 0, 0);
  }
  function update(
    input: AtmosphereUpdateInput,
    dt: number,
    curRainIntensity: number,
    curWindSpeedX: number,
    curWindSpeedZ: number,
    weatherChangedJump: boolean,
  ) {
    const isCockpit = cockpitView(input.aircraft, input.cameraMode) !== null;
    const localInCloudSmooth = uniforms.uLocalInCloud.value;
    const cloudsActive = uniforms.uCloudsEnabled.value > 0.5;
    const isImcStorm = cloudsActive && input.weather === 'imc-storm';
    const { x: velX, y: velY, z: velZ } = input.aircraftVel;
    const vapor = uniforms.uVaporScroll.value;
    const flowX = -curWindSpeedX * 0.45;
    const flowZ = -curWindSpeedZ * 0.45;
    vapor.set(
      (vapor.x + flowX * dt) % (VAPOR_BOX_X * RAIN_SCROLL_WRAP_MULT),
      (vapor.y - 2.4 * dt) % (VAPOR_BOX_Y * RAIN_SCROLL_WRAP_MULT),
      (vapor.z + flowZ * dt) % (VAPOR_BOX_Z * RAIN_SCROLL_WRAP_MULT),
    );

    const RAIN_FALL_MPS = 9.0;
    const RAIN_WRAP_XZ = RAIN_BOX_XZ * RAIN_SCROLL_WRAP_MULT;
    const RAIN_WRAP_Y = RAIN_BOX_Y * RAIN_SCROLL_WRAP_MULT;
    _rainWorldVel.set(-curWindSpeedX, -RAIN_FALL_MPS, -curWindSpeedZ);
    _rainScroll.addScaledVector(_rainWorldVel, dt);
    _rainScroll.set(
      ((_rainScroll.x % RAIN_WRAP_XZ) + RAIN_WRAP_XZ) % RAIN_WRAP_XZ,
      ((_rainScroll.y % RAIN_WRAP_Y) + RAIN_WRAP_Y) % RAIN_WRAP_Y,
      ((_rainScroll.z % RAIN_WRAP_XZ) + RAIN_WRAP_XZ) % RAIN_WRAP_XZ,
    );

    const exteriorPrecipMask = isImcStorm
      ? 1.0
      : THREE.MathUtils.lerp(0.8, 1.0, THREE.MathUtils.clamp(localInCloudSmooth * 1.85, 0.0, 1.0));
    const effectiveExteriorRain = curRainIntensity * exteriorPrecipMask;
    const showRainParticles = input.weatherFxVisible && effectiveExteriorRain > 0.04;
    rainVolume.mesh.visible = showRainParticles;
    if (showRainParticles) {
      rainVolume.uRainScroll.value.copy(_rainScroll);
      rainVolume.uApparentVel.value.copy(_rainWorldVel).sub(input.aircraftVel);
      const drawingHeight = Math.max(1, renderer.domElement.height);
      const fovRad = THREE.MathUtils.degToRad(input.camera.fov);
      rainVolume.uPixelAngle.value = (2.0 * Math.tan(fovRad * 0.5)) / drawingHeight;
      rainVolume.uMinCamDist.value = isCockpit ? 1.8 : 2.6;
      rainVolume.uRainOpacity.value = effectiveExteriorRain * (isCockpit ? 0.45 : 1.0);
    } else {
      rainVolume.uRainOpacity.value = 0;
    }

    const showVaporShreds = cloudsActive && input.weatherFxVisible && localInCloudSmooth >= 0.12;
    vaporVolume.mesh.visible = showVaporShreds;
    if (showVaporShreds) {
      vaporVolume.uVaporOpacity.value = THREE.MathUtils.smoothstep(localInCloudSmooth, 0.12, 0.65);
      vaporVolume.uVaporVel.value.set(flowX - velX, -2.4 - velY, flowZ - velZ);
      vaporVolume.uVaporMinDist.value = isCockpit ? 4.2 : 15.8;
    } else {
      vaporVolume.uVaporOpacity.value = 0;
    }

    // Keep canopy flow responsive through the fighter's supersonic range.
    // World particles above already move relative to the actual velocity.
    const fighter = input.aircraft !== null && FLEET[input.aircraft].family === 'fighter';
    const speedNorm = THREE.MathUtils.clamp(
      input.aircraftVel.length() / (fighter ? 370 : 108),
      0.25,
      1.35,
    );
    uniforms.uAircraftSpeedNorm.value = speedNorm;

    uniforms.uCockpitRainStrength.value = windshieldRain.update({
      dt,
      isCockpit,
      weatherFxVisible: input.weatherFxVisible,
      rainIntensity: curRainIntensity,
      localInCloud: localInCloudSmooth,
      speedNorm,
      aircraftQuaternion: input.aircraft === null ? null : input.attitude,
      fallbackFwdX: uniforms.uAircraftFwd.value.x,
      fallbackFwdZ: uniforms.uAircraftFwd.value.z,
      fallbackRightX: -uniforms.uAircraftFwd.value.z,
      fallbackRightZ: uniforms.uAircraftFwd.value.x,
      weatherChangedJump,
    });
  }

  return { shiftOrigin, reset, update, windshield: windshieldRain.uniforms };
}
