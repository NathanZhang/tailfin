import type { Airframe, AssemblyContext } from '../../runtime';
import { applyF35BGear, applyF35BStovl } from './animation';
import { createStovlAction } from './stovl';
import { installFighterCockpit, prepareFighterPreview } from '../f35/cockpit';

export async function assemble(context: AssemblyContext<'f-35b'>): Promise<Airframe> {
  const { scene: root, byName } = await context.loadModel();
  const body = byName.get('Airframe')!;
  applyF35BGear(body, 0);
  const action = createStovlAction(body);

  return {
    root,
    exterior: body,
    action,
    rig: { surfaces: new Map() },
    preparePreview(model) {
      applyF35BGear(model, 0);
      applyF35BStovl(model, 0, 0);
      prepareFighterPreview(model);
    },
    update: installFighterCockpit(context, byName, () => action.conversion),
  };
}
