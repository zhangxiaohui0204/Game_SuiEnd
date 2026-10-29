import { enactPolicy, planEnactPolicy, planRepealPolicy, repealPolicy } from '../policy';
import { register } from './registry';

register(
  'policy.enact',
  (state, command, ctx) => enactPolicy(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planEnactPolicy(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'policy.repeal',
  (state, command, ctx) => repealPolicy(state, ctx.actorFactionId, command.policyId, ctx.balance),
  (state, command, ctx) => {
    const plan = planRepealPolicy(state, ctx.actorFactionId, command.policyId, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
