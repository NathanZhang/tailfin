import type { VehicleAction } from './index';

type Skill = Pick<
  VehicleAction,
  'world' | 'shadowFocus' | 'climbM' | 'prepare' | 'rebase' | 'reset'
> & {
  status(): { busy: boolean; elapsedSeconds: number };
  trigger(): boolean;
  step(...args: Parameters<VehicleAction['step']>): void;
};

interface TrackingView {
  readonly fStop?: number | undefined;
  frame(time: number, camera: Parameters<VehicleAction['step']>[3]): boolean;
  reset(): void;
  orbit(dx: number, dy: number): void;
  zoom(delta: number): void;
}

export function primaryAction(skill: Skill, view?: TrackingView): VehicleAction {
  let following = false;
  function releaseView() {
    following = false;
    view?.reset();
  }
  return {
    ...skill,
    id: 'primary',
    get following() {
      return following;
    },
    get fStop() {
      return following ? view?.fStop : undefined;
    },
    status: () => ({ ...skill.status(), following }),
    trigger(follow) {
      if (!skill.trigger()) return false;
      following = !!view && follow;
      return true;
    },
    step(dt, velocity, wind, camera) {
      const state = skill.status();
      if (following && !state.busy) releaseView();
      const cut = following && !!view && view.frame(state.elapsedSeconds, camera);
      skill.step(dt, velocity, wind, camera);
      return cut;
    },
    orbit(dx, dy) {
      view?.orbit(dx, dy);
    },
    zoom(delta) {
      view?.zoom(delta);
    },
    releaseView,
    reset() {
      releaseView();
      skill.reset();
    },
  };
}
