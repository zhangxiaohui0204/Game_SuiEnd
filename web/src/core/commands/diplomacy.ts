import { executeDiplomacyAction, planDiplomacyAction } from '../diplomacy';
import { register } from './registry';

register(
  'diplomacy.action',
  (state, command, ctx) =>
    executeDiplomacyAction(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planDiplomacyAction(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
