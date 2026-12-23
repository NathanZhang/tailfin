import { speedsFromMps, type TailfinPlugin, type IntegratedMotion } from '@/plugins/sdk';

const motion: IntegratedMotion = {
  model: 'integrated',
  ...speedsFromMps(0, 320, 500),
  envelope: {
    minimumM: 1500,
    cruiseM: 30000,
    maximumM: 50000,
    stepM: 2500,
    manualCeilingM: 60000,
    terrainClearanceM: 400,
    minimumAglM: 25,
    climbMps: 100,
    descentMps: 120,
    captureM: 250,
  },
  instruments: { speed: 'm/s', altitude: 'km', verticalSpeed: 'm/s' },
  guidance: 'driver',
  turbulence: 0,
  create() {
    let holdX = 0;
    return {
      reset({ pose }) {
        holdX = pose.x;
      },
      rebase(dx) {
        holdX -= dx;
      },
      advance(input, pose) {
        const { dt, autopilot, targetAltitudeM, altitudeHold } = input;
        const error = targetAltitudeM - pose.y;
        const { climbMps, descentMps, captureM } = motion.envelope;
        pose.vx = autopilot ? Math.max(-320, Math.min(320, holdX - pose.x)) : input.rollAxis * 320;
        pose.vz = -input.throttleAxis * 300;
        pose.vy = altitudeHold
          ? Math.max(-descentMps, Math.min(climbMps, (error * climbMps) / captureM))
          : input.pitchAxis * 100;
        pose.x += pose.vx * dt;
        pose.y += pose.vy * dt;
        pose.z += pose.vz * dt;
        pose.yawRad -= input.rudderAxis * dt;
      },
    };
  },
};

export default {
  apiVersion: 1,
  id: 'vector-flight',
  riders: {},
  vehicles: {
    probe: {
      category: 'general',
      manufacturer: 'Vector',
      model: 'Probe',
      tag: 'TEST',
      span: 11.67,
      shadowHalfExtentM: 7,
      motion,
      art: 'plugins/vector-flight/probe',
      assets: { model: 'plugins/vector-flight/probe.glb', requiredNodes: ['Fuselage_Body'] },
      camera: {
        formationSpanM: 11.67,
        cockpit: null,
        wing: null,
        exterior: {
          chase: { distance: 1, lead: 1 },
          airToAir: { distance: 1, lead: 1 },
          valley: { distance: 1, lead: 1 },
        },
      },
      audio: {
        pistonGain: 0,
        turbofans: null,
        cabinGain: 0,
        flapMotor: false,
        cabinCutoffHz: 900,
        cabinResonanceDb: 0,
        windRangeKt: 200,
        windGain: 0.25,
      },
      async load() {
        return {
          createVehicle({ model }) {
            return { root: model.scene, exterior: model.scene, animate() {} };
          },
        };
      },
    },
  },
} as const satisfies TailfinPlugin;
