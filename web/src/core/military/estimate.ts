import { battlePowers, captureChanceOf, type BattleContext } from '../battle';
import { modifiersOf } from '../modifiers';
import type { GameState } from '../types';
import type { Balance } from '../../data/schemas';

export interface BattleEstimate {
  attackerPower: number;
  defenderPower: number;
  attackerMin: number;
  attackerMax: number;
  winChance: number;
  captureChance: number;
  formation: string;
  tactics: string[];
  duel: boolean;
  siegeLevel: number;
}

/** 战力预估：与 resolveBattle 共用 battlePowers，roll=0/0.5/1 给出区间。 */
export function estimateBattle(
  state: GameState,
  armyId: string,
  targetCityId: string,
  balance: Balance
): BattleEstimate | null {
  const army = state.armies[armyId];
  const city = state.cities[targetCityId];
  const leader = army === undefined ? undefined : state.officers[army.leaderId];
  if (army === undefined || city === undefined || leader === undefined) {
    return null;
  }
  const defenderLeader =
    city.governorId === null ? null : (state.officers[city.governorId] ?? null);
  const context: BattleContext = {
    balance,
    rng: state.rng,
    date: state.date,
    army,
    city,
    attackerLeader: leader,
    defenderLeader,
    attackerFactionName: state.factions[army.factionId]?.name ?? army.factionId,
    defenderFactionName: state.factions[city.factionId]?.name ?? city.factionId,
    // 预估必须与真实结算传同一组政策修正，否则「城破概率」会骗人。
    policyAttack: modifiersOf(state, army.factionId, balance).attack,
    policyDefense: modifiersOf(state, city.factionId, balance).defense
  };
  const mid = battlePowers(context, 0.5);
  const min = battlePowers(context, 0);
  const max = battlePowers(context, 1);
  const captureChance = captureChanceOf(
    mid.attackerPower,
    mid.defenderPower,
    city.morale,
    city,
    balance
  );
  return {
    attackerPower: mid.attackerPower,
    defenderPower: mid.defenderPower,
    attackerMin: min.attackerPower,
    attackerMax: max.attackerPower,
    winChance: Math.min(
      0.95,
      Math.max(0.05, 0.5 + (mid.attackerPower / Math.max(1, mid.defenderPower) - 1) * 0.35)
    ),
    captureChance,
    formation: army.formation ?? 'fish_scale',
    tactics: [...(army.tactics ?? [])],
    duel: army.duel === true,
    siegeLevel: city.siege
  };
}

// ---------- 出征目标与路线预览（P3-03） ----------

/** 地图目标模式所需信息：可达者带路线与 ETA，不可达者带首条阻塞原因。 */
