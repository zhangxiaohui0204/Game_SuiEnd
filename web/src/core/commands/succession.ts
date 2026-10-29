import { executeSetHeir, planSetHeir } from '../succession';
import { register } from './registry';

register(
  'succession.setHeir',
  (state, command, ctx) =>
    executeSetHeir(state, ctx.actorFactionId, command.officerId, ctx.balance.succession),
  (state, command, ctx) => {
    const plan = planSetHeir(
      state,
      ctx.actorFactionId,
      command.officerId,
      ctx.balance.succession
    );
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
