export interface WorldPoint {
  readonly lat: number;
  readonly lon: number;
  readonly altM: number;
}

export interface SessionActor {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  releaseControls?(): void;
  step(dt: number, elapsed: number, controlled: boolean): void;
  applyOriginShift(shiftX: number, shiftZ: number): void;
  dispose(): void;
}

export interface ActivityStatus {
  readonly kind: string;
  readonly phase: 'running' | 'completed' | 'failed';
  readonly elapsedSeconds: number;
  readonly completed: number;
  readonly total: number;
}

export interface Activity {
  step(dt: number, point: WorldPoint): void;
  status(): ActivityStatus;
  dispose?(): void;
}

export type SessionStatus =
  | ActivityStatus
  | { readonly kind: 'free-flight'; readonly phase: 'free' };

export class FlightSession<T extends SessionActor> {
  private readonly actors: Set<T>;
  private active: T;
  private activity: Activity | undefined;
  private busy = false;

  private requireBoundary() {
    if (this.busy) throw new Error('Change flight session state between frames');
  }

  private invoke(callback: () => void) {
    this.requireBoundary();
    this.busy = true;
    try {
      callback();
    } finally {
      this.busy = false;
    }
  }

  constructor(
    private readonly primary: T,
    private readonly locate: (x: number, z: number) => { lat: number; lon: number },
  ) {
    this.actors = new Set([primary]);
    this.active = primary;
  }

  get controlled(): T {
    return this.active;
  }

  get point(): WorldPoint {
    const { x, y, z } = this.active.position;
    const { lat, lon } = this.locate(x, z);
    return { lat, lon, altM: y };
  }

  join(actor: T) {
    this.requireBoundary();
    if (!this.actors.size || this.actors.has(actor)) throw new Error('Invalid actor registration');
    this.actors.add(actor);
  }

  takeControl(actor: T) {
    this.requireBoundary();
    if (!this.actors.has(actor)) throw new Error('Unknown session actor');
    if (this.active === actor) return;
    this.endActivity();
    this.invoke(() => this.active.releaseControls?.());
    this.active = actor;
  }

  leave(actor: T) {
    this.requireBoundary();
    if (actor === this.primary || !this.actors.has(actor)) return;
    if (actor === this.active) this.takeControl(this.primary);
    this.actors.delete(actor);
    this.invoke(() => actor.dispose());
  }

  start(activity: Activity) {
    this.requireBoundary();
    if (!this.actors.size) throw new Error('Closed flight session');
    this.endActivity();
    this.activity = activity;
  }

  get status(): SessionStatus {
    return this.activity?.status() ?? { kind: 'free-flight', phase: 'free' };
  }

  endActivity() {
    this.requireBoundary();
    const previous = this.activity;
    this.activity = undefined;
    if (previous) this.invoke(() => previous.dispose?.());
  }

  step(dt: number, elapsed: number) {
    this.requireBoundary();
    if (!this.actors.size) throw new Error('Closed flight session');
    this.busy = true;
    try {
      for (const actor of this.actors) actor.step(dt, elapsed, actor === this.active);
      const point = this.point;
      if (dt > 0) this.activity?.step(dt, point);
      return point;
    } finally {
      this.busy = false;
    }
  }

  applyOriginShift(
    shiftX: number,
    shiftZ: number,
    reproject?: (x: number, z: number) => { x: number; z: number },
  ) {
    this.invoke(() => {
      for (const actor of this.actors) {
        if (actor === this.active || !reproject) actor.applyOriginShift(shiftX, shiftZ);
        else {
          const { x, z } = actor.position;
          const next = reproject(x, z);
          actor.applyOriginShift(x - next.x, z - next.z);
        }
      }
    });
  }

  reset() {
    this.clear(false);
  }

  dispose() {
    this.clear(true);
  }

  private clear(closing: boolean) {
    if (!this.actors.size) return;
    this.requireBoundary();
    this.busy = true;
    const errors: unknown[] = [];
    const attempt = (call: () => void) => {
      try {
        call();
      } catch (error) {
        errors.push(error);
      }
    };
    const previous = this.activity;
    this.activity = undefined;
    attempt(() => previous?.dispose?.());
    attempt(() => this.active.releaseControls?.());
    this.active = this.primary;
    for (const actor of this.actors) {
      if (actor === this.primary && !closing) continue;
      this.actors.delete(actor);
      attempt(() => actor.dispose());
    }
    this.busy = false;
    if (errors.length) throw new AggregateError(errors, 'Flight session cleanup failed');
  }
}
