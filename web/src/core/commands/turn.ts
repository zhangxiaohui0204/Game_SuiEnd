import { AI_ENABLED_FLAG, runAiFactions } from '../ai';
import { resolveTurn } from '../turn';
import { HISTORY_INERTIA_FLAG, HISTORY_INERTIA_VALUES } from './historyInertia';
import { can, execute, fail, register } from './registry';
import type { DomainEvent } from '../types';

register(
  'turn.end',
  (state, _command, ctx) => {
    if (ctx.actorFactionId !== state.playerFactionId) {
      return fail('E_NOT_OWNER', '只有玩家势力可以结束回合');
    }
    let base = state;
    const aiEvents: DomainEvent[] = [];
    if (state.flags[AI_ENABLED_FLAG] === 1) {
      const ai = runAiFactions(state, ctx.balance, ctx.balance.ai, { can, execute });
      base = ai.state;
      aiEvents.push(...ai.events);
    }
    const turn = resolveTurn(base, ctx.balance);
    const events: DomainEvent[] = [
      { type: 'turn.ended', date: turn.state.date },
      ...aiEvents,
      ...turn.events
    ];
    for (const report of turn.reports) {
      events.push({ type: 'battle.finished', report });
      if (report.cityCaptured) {
        events.push({
          type: 'city.captured',
          cityId: report.cityId,
          fromFactionId: report.defenderFactionId,
          toFactionId: report.attackerFactionId
        });
      }
    }
    for (const factionId of turn.eliminatedFactionIds) {
      events.push({ type: 'faction.eliminated', factionId });
    }
    return { ok: true, state: turn.state, events };
  },
  (state, _command, ctx) =>
    ctx.actorFactionId === state.playerFactionId
      ? { ok: true }
      : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以结束回合' }
);

// ---------- settings.historyInertia（P1-10c） ----------

register(
  'settings.historyInertia',
  (state, command, ctx) => {
    if (ctx.actorFactionId !== state.playerFactionId) {
      return fail('E_NOT_OWNER', '只有玩家势力可以修改历史惯性');
    }
    return {
      ok: true,
      state: {
        ...state,
        flags: {
          ...state.flags,
          [HISTORY_INERTIA_FLAG]: HISTORY_INERTIA_VALUES[command.level]
        }
      },
      events: []
    };
  },
  (state, _command, ctx) =>
    ctx.actorFactionId === state.playerFactionId
      ? { ok: true }
      : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以修改历史惯性' }
);
