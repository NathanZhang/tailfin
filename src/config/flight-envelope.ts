export interface FlightEnvelope {
  readonly minimumM: number;
  readonly cruiseM: number;
  readonly maximumM: number;
  readonly stepM: number;
  readonly manualCeilingM: number;
  readonly terrainClearanceM: number;
  readonly minimumAglM: number;
  readonly climbMps: number;
  readonly descentMps: number;
  readonly captureM: number;
}

export interface FlightInstruments {
  readonly speed?: 'kt' | 'km/h' | 'm/s' | 'km/s';
  readonly altitude?: 'm' | 'ft' | 'km';
  readonly verticalSpeed?: 'fpm' | 'm/s';
}

export interface FlightOptions {
  readonly envelope?: FlightEnvelope;
  readonly instruments?: FlightInstruments;
  readonly guidance?: 'tour' | 'driver' | 'manual';
  readonly altitudeSelector?: boolean;
  readonly flaps?: boolean;
}

const legacy: FlightEnvelope = {
  minimumM: 4000,
  cruiseM: 12000,
  maximumM: 12000,
  stepM: 1000,
  manualCeilingM: 20000,
  terrainClearanceM: 1000,
  minimumAglM: 65,
  climbMps: 240,
  descentMps: 220,
  captureM: 500,
};

export function flightEnvelope(profile: FlightOptions): FlightEnvelope {
  return profile.envelope ?? legacy;
}

export function captureRange(envelope: FlightEnvelope) {
  return [
    Math.min(legacy.minimumAglM, envelope.minimumAglM),
    Math.max(legacy.manualCeilingM, envelope.manualCeilingM),
  ] as const;
}

export function hasAltitudeSelector(profile: FlightOptions): boolean {
  return profile.altitudeSelector ?? profile.guidance !== 'manual';
}

export function validateFlightOptions(profile: FlightOptions): void {
  const { guidance, altitudeSelector, instruments } = profile;
  const e = flightEnvelope(profile);
  if (!(
    Number.isFinite(e.minimumM) &&
    e.minimumM >= 0 &&
    e.minimumM <= e.cruiseM &&
    e.cruiseM <= e.maximumM &&
    e.maximumM > e.minimumM &&
    e.maximumM <= e.manualCeilingM &&
    Number.isFinite(e.manualCeilingM) &&
    [e.stepM, e.climbMps, e.descentMps, e.captureM].every((n) => Number.isFinite(n) && n > 0) &&
    Number.isSafeInteger(Math.ceil((e.maximumM - e.minimumM) / e.stepM)) &&
    Number.isFinite(e.terrainClearanceM) &&
    e.terrainClearanceM >= e.minimumAglM &&
    Number.isFinite(e.minimumAglM) &&
    e.minimumAglM >= 0
  ))
    throw new RangeError('Invalid flight envelope');
  if (
    (guidance !== undefined && !['tour', 'driver', 'manual'].includes(guidance)) ||
    (altitudeSelector !== undefined && typeof altitudeSelector !== 'boolean') ||
    (profile.flaps !== undefined && typeof profile.flaps !== 'boolean')
  )
    throw new RangeError('Invalid flight guidance');
  if (
    instruments &&
    ((instruments.speed !== undefined &&
      !['kt', 'km/h', 'm/s', 'km/s'].includes(instruments.speed)) ||
      (instruments.altitude !== undefined && !['m', 'ft', 'km'].includes(instruments.altitude)) ||
      (instruments.verticalSpeed !== undefined &&
        !['fpm', 'm/s'].includes(instruments.verticalSpeed)))
  )
    throw new RangeError('Invalid flight instruments');
}

const steps = (span: number, step: number) => Math.ceil(span / step - 1e-9);

export function altitudeScale(e: FlightEnvelope) {
  const cruise = steps(e.cruiseM - e.minimumM, e.stepM);
  const last = cruise + steps(e.maximumM - e.cruiseM, e.stepM);
  function at(index: number) {
    const tick = Math.round(index);
    if (tick <= 0) return e.minimumM;
    if (tick >= last) return e.maximumM;
    return e.cruiseM + (tick - cruise) * e.stepM;
  }
  function above(meters: number) {
    if (meters <= e.minimumM) return 0;
    if (meters >= e.maximumM) return last;
    return cruise + steps(meters - e.cruiseM, e.stepM);
  }
  function nearest(meters: number) {
    if (!Number.isFinite(meters)) return cruise;
    const hi = above(meters);
    return hi > 0 && meters < (at(hi - 1) + at(hi)) / 2 ? hi - 1 : hi;
  }
  return { last, nearest, above, at };
}
