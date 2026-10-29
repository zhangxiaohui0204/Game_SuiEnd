import { executeIntelRecon, planIntelRecon } from '../intel';
import { register } from './registry';

register(
  'intel.recon',
  (state, command, ctx) => executeIntelRecon(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planIntelRecon(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
