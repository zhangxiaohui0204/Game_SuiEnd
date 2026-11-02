import { appointGovernors, planAppointGovernors } from '../batch';
import {
  appoint,
  dismiss,
  executeOfficer,
  persuade,
  planAppoint,
  planDismiss,
  planExecute,
  planPersuade,
  planRecruit,
  planRelease,
  planReward,
  recruit,
  release,
  reward
} from '../personnelCommands';
import { planSearchTalent, searchTalent } from '../talent';
import { register } from './registry';

// ---------- personnel.recruit / personnel.reward（P2-01） ----------

register(
  'personnel.recruit',
  (state, command, ctx) => recruit(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planRecruit(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.reward',
  (state, command, ctx) => reward(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planReward(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.persuade',
  (state, command, ctx) => persuade(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planPersuade(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.release',
  (state, command, ctx) => release(state, ctx.actorFactionId, command.officerId, ctx.balance),
  (state, command, ctx) => {
    const plan = planRelease(state, ctx.actorFactionId, command.officerId);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.execute',
  (state, command, ctx) =>
    executeOfficer(state, ctx.actorFactionId, command.officerId, ctx.balance),
  (state, command, ctx) => {
    const plan = planExecute(state, ctx.actorFactionId, command.officerId);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.appoint',
  (state, command, ctx) => appoint(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planAppoint(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'personnel.appointGovernors',
  (state, _command, ctx) => appointGovernors(state, ctx.actorFactionId, ctx.balance),
  (state, _command, ctx) => {
    const plan = planAppointGovernors(state, ctx.actorFactionId, ctx.balance);
    if (plan.assignments.length === 0) {
      return {
        ok: false,
        code: 'E_PREREQUISITE',
        message: plan.vacancies === 0 ? '本势力没有空缺的太守位' : '空缺太守位没有合适的本城武将'
      };
    }
    return { ok: true };
  }
);

register(
  'personnel.dismiss',
  (state, command, ctx) => dismiss(state, ctx.actorFactionId, command.officerId, ctx.balance),
  (state, command, ctx) => {
    const plan = planDismiss(state, ctx.actorFactionId, command.officerId);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

// ---------- personnel.searchTalent（P5-03/F7） ----------

register(
  'personnel.searchTalent',
  (state, command, ctx) => searchTalent(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planSearchTalent(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);
