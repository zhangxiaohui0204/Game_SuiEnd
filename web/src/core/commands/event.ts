import { chooseEvent, planEventChoice } from '../events';
import { register } from './registry';

register(
  'event.choose',
  (state, command, ctx) => chooseEvent(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planEventChoice(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
