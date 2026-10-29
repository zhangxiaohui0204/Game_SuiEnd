import { batchDevelop, planBatchDevelop } from '../batch';
import { develop, planDevelop } from '../city';
import { register } from './registry';

register(
  'city.develop',
  (state, command, ctx) => develop(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planDevelop(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'city.batchDevelop',
  (state, command, ctx) => batchDevelop(state, ctx.actorFactionId, command.action, ctx.balance),
  (state, command, ctx) => {
    const plan = planBatchDevelop(state, ctx.actorFactionId, command.action, ctx.balance);
    if (plan.targets.length === 0) {
      const first = plan.skipped[0];
      return {
        ok: false,
        code: 'E_PREREQUISITE',
        message: first === undefined ? '没有可执行批量指令的城池' : first.message
      };
    }
    return { ok: true };
  }
);
