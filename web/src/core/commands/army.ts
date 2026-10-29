import {
  createArmy,
  disband,
  march,
  orders,
  planCreateArmy,
  planDisband,
  planMarch,
  planOrders,
  planResupply,
  planRetreat,
  resupply,
  retreat
} from '../military';
import { register } from './registry';

register(
  'army.create',
  (state, command, ctx) => createArmy(state, ctx.actorFactionId, command),
  (state, command, ctx) => {
    const plan = planCreateArmy(state, ctx.actorFactionId, command);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'army.march',
  (state, command, ctx) => march(state, ctx.actorFactionId, command),
  (state, command, ctx) => {
    const plan = planMarch(state, ctx.actorFactionId, command);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'army.disband',
  (state, command, ctx) => disband(state, ctx.actorFactionId, command.armyId),
  (state, command, ctx) => {
    const plan = planDisband(state, ctx.actorFactionId, command.armyId);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'army.retreat',
  (state, command, ctx) => retreat(state, ctx.actorFactionId, command.armyId),
  (state, command, ctx) => {
    const plan = planRetreat(state, ctx.actorFactionId, command.armyId);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'army.resupply',
  (state, command, ctx) => resupply(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planResupply(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'army.orders',
  (state, command, ctx) => orders(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planOrders(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
