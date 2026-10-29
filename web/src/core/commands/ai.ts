import { runAiFactions } from '../ai';
import { can, execute, fail, register } from './registry';

register(
  'ai.run',
  (state, _command, ctx) => {
    if (ctx.actorFactionId !== state.playerFactionId) {
      return fail('E_NOT_OWNER', '只有玩家势力可以运行 AI');
    }
    const ai = runAiFactions(state, ctx.balance, ctx.balance.ai, { can, execute });
    return { ok: true, state: ai.state, events: ai.events };
  },
  (state, _command, ctx) =>
    ctx.actorFactionId === state.playerFactionId
      ? { ok: true }
      : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以运行 AI' }
);
