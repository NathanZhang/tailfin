import type { Airframe, AssemblyContext } from '../../runtime';
import { setFighterGear } from './animation';
import { installFighterCockpit, prepareFighterPreview } from './cockpit';

export async function assemble(context: AssemblyContext<'f-35c'>): Promise<Airframe> {
  const { scene: root, byName } = await context.loadModel();
  const body = byName.get('Airframe')!;
  setFighterGear(body, false);
  return {
    root,
    exterior: body,
    // The original UV atlas combines airframe, gear and painted markings.
    rig: { surfaces: new Map() },
    preparePreview(model) {
      setFighterGear(model, false);
      prepareFighterPreview(model);
    },
    update: installFighterCockpit(context, byName),
  };
}
