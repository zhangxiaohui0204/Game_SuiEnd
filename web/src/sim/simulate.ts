/**
 * P4-03 无头平衡模拟：所有势力交给 AI，自动选择事件首选项，跑完整回合。
 * 不依赖 React/DOM；固定种子可复现，供 P4-04/P4-05 调参。
 */
import { runAiFactions } from '../core/ai';
import { can, execute } from '../core/commands';
import { EVENT_OFFER } from '../core/events';
import { initGame } from '../core/state';
import { resolveTurn } from '../core/turn';
import type { GameState } from '../core/types';
import type { GameData } from '../data/schemas';
import { SUI_617_SCENARIO } from '../data/scenario';

export interface SimGameOptions {
  seed: number;
  maxYears: number;
  /** 平衡模拟可轮换“玩家势力”，避免历史事件只服务唐。 */
  playerFactionId?: string;
}

export interface SimGameResult {
  seed: number;
  playerFactionId: string;
  months: number;
  years: number;
  endReason: 'unified' | 'deadline' | 'no_cities' | 'error';
  winner: string | null;
  factionsAlive: number;
  cities: number;
  totalGold: number;
  totalFood: number;
  totalGarrison: number;
  battles: number;
  cityCaptures: number;
  attackerWins: number;
  attackerPowerSum: number;
  defenderPowerSum: number;
  attackerTroopsSum: number;
  defenderTroopsSum: number;
  eliminations: number;
  firstEliminationYear: number | null;
  aiCommands: number;
  aiEvaluations: number;
  eventChoices: number;
  error: string | null;
}

function factionCityCount(state: GameState, factionId: string): number {
  return Object.values(state.cities).filter((city) => city.factionId === factionId).length;
}

function activeFactionIds(state: GameState): string[] {
  return Object.keys(state.factions)
    .filter((factionId) => factionCityCount(state, factionId) > 0)
    .sort();
}

function autoResolveEvents(
  state: GameState,
  data: GameData
): { state: GameState; choices: number } {
  let current = state;
  let choices = 0;

  for (let guard = 0; guard < 32; guard += 1) {
    const offer = current.pendingEvents.find((event) => event.eventId === EVENT_OFFER);
    if (offer === undefined) {
      break;
    }
    const eventId = offer.payload?.eventId;
    if (typeof eventId !== 'string') {
      break;
    }
    const config = data.balance.events.find((event) => event.id === eventId);
    const optionId = config?.options[0]?.id;
    if (optionId === undefined) {
      break;
    }
    const result = execute(
      current,
      { type: 'event.choose', eventId, optionId },
      { actorFactionId: current.playerFactionId, balance: data.balance }
    );
    if (!result.ok) {
      break;
    }
    current = result.state;
    choices += 1;
  }

  return { state: current, choices };
}

/** 跑一局；默认最多 20 年。 */
export function simulateGame(data: GameData, options: SimGameOptions): SimGameResult {
  const maxMonths = Math.max(1, Math.floor(options.maxYears * 12));
  const scenario =
    options.playerFactionId === undefined
      ? SUI_617_SCENARIO
      : { ...SUI_617_SCENARIO, playerFactionId: options.playerFactionId };
  let state = initGame(data, scenario, options.seed);
  let months = 0;
  let battles = 0;
  let cityCaptures = 0;
  let attackerWins = 0;
  let attackerPowerSum = 0;
  let defenderPowerSum = 0;
  let attackerTroopsSum = 0;
  let defenderTroopsSum = 0;
  let eliminations = 0;
  let firstEliminationYear: number | null = null;
  let aiCommands = 0;
  let aiEvaluations = 0;
  let eventChoices = 0;

  try {
    while (months < maxMonths) {
      const activeBefore = activeFactionIds(state);
      if (activeBefore.length <= 1) {
        break;
      }

      const ai = runAiFactions(
        state,
        data.balance,
        data.balance.ai,
        { can, execute },
        {
          includePlayer: true
        }
      );
      state = ai.state;
      for (const report of Object.values(ai.reports)) {
        aiCommands += report.commands;
        aiEvaluations += report.evaluations;
      }

      const turn = resolveTurn(state, data.balance);
      state = turn.state;
      months += 1;
      battles += turn.reports.length;
      cityCaptures += turn.reports.filter((report) => report.cityCaptured).length;
      attackerWins += turn.reports.filter((report) => report.winner === 'attacker').length;
      for (const report of turn.reports) {
        attackerPowerSum += report.attackerPower;
        defenderPowerSum += report.defenderPower;
        attackerTroopsSum += report.attackerTroops;
        defenderTroopsSum += report.defenderTroops;
      }
      if (turn.eliminatedFactionIds.length > 0) {
        eliminations += turn.eliminatedFactionIds.length;
        firstEliminationYear ??= state.date.year;
      }

      const events = autoResolveEvents(state, data);
      state = events.state;
      eventChoices += events.choices;

      if (activeFactionIds(state).length <= 1) {
        break;
      }
    }

    const active = activeFactionIds(state);
    const winner = active.length === 1 ? active[0]! : null;
    const endReason: SimGameResult['endReason'] =
      winner !== null ? 'unified' : active.length === 0 ? 'no_cities' : 'deadline';
    const cities = Object.values(state.cities);

    return {
      seed: options.seed,
      playerFactionId: state.playerFactionId,
      months,
      years: months / 12,
      endReason,
      winner,
      factionsAlive: active.length,
      cities: cities.length,
      totalGold: cities.reduce((sum, city) => sum + city.gold, 0),
      totalFood: cities.reduce((sum, city) => sum + city.food, 0),
      totalGarrison: cities.reduce((sum, city) => sum + city.garrison, 0),
      battles,
      cityCaptures,
      attackerWins,
      attackerPowerSum,
      defenderPowerSum,
      attackerTroopsSum,
      defenderTroopsSum,
      eliminations,
      firstEliminationYear,
      aiCommands,
      aiEvaluations,
      eventChoices,
      error: null
    };
  } catch (error) {
    const active = activeFactionIds(state);
    return {
      seed: options.seed,
      playerFactionId: state.playerFactionId,
      months,
      years: months / 12,
      endReason: 'error',
      winner: active.length === 1 ? active[0]! : null,
      factionsAlive: active.length,
      cities: Object.keys(state.cities).length,
      totalGold: 0,
      totalFood: 0,
      totalGarrison: 0,
      battles,
      cityCaptures,
      attackerWins,
      attackerPowerSum,
      defenderPowerSum,
      attackerTroopsSum,
      defenderTroopsSum,
      eliminations,
      firstEliminationYear,
      aiCommands,
      aiEvaluations,
      eventChoices,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
