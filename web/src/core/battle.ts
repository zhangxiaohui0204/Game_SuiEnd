/**
 * 战斗结算（P1-09，GAME_DESIGN §5.3）。
 * 纯函数：不接触 GameState，只接收只读快照与随机数流，返回战报和推进后的 Rng。
 * P1 不实现阵法/战法/兵种相克，系数固定为 1；这些在 P2 通过 modifiers 接入。
 */
import type { Balance } from '../data/schemas';
import { nextFloat } from './rng';
import type { Army, BattleReport, City, GameDate, Officer, Rng, TroopMix } from './types';

export function troopTotal(troops: TroopMix): number {
  return troops.infantry + troops.cavalry + troops.archer + troops.navy;
}

/** 按存活总数等比例缩放四兵种，余数按容量分配，保证总数精确且不超出原兵力。 */
export function scaleTroops(troops: TroopMix, survivors: number): TroopMix {
  const total = troopTotal(troops);
  if (total === 0 || survivors <= 0) {
    return { infantry: 0, cavalry: 0, archer: 0, navy: 0 };
  }
  const ratio = Math.min(1, survivors / total);
  const scaled: TroopMix = {
    infantry: Math.floor(troops.infantry * ratio),
    cavalry: Math.floor(troops.cavalry * ratio),
    archer: Math.floor(troops.archer * ratio),
    navy: Math.floor(troops.navy * ratio)
  };

  let remaining = Math.min(survivors, total) - troopTotal(scaled);
  const keys: Array<keyof TroopMix> = ['infantry', 'cavalry', 'archer', 'navy'];
  for (const key of keys) {
    if (remaining <= 0) {
      break;
    }
    const capacity = troops[key] - scaled[key];
    const add = Math.min(capacity, remaining);
    scaled[key] += add;
    remaining -= add;
  }
  return scaled;
}

export interface BattleContext {
  balance: Balance;
  rng: Rng;
  date: GameDate;
  army: Army;
  city: City;
  attackerLeader: Officer;
  defenderLeader: Officer | null;
  attackerFactionName: string;
  defenderFactionName: string;
}

export interface BattleOutcome {
  report: BattleReport;
  rng: Rng;
}

function attackerPower(army: Army, leader: Officer, roll: number): number {
  const troops = troopTotal(army.troops);
  return Math.floor(
    Math.pow(troops, 0.9) *
      (0.5 + leader.stats.lead / 100) *
      (0.5 + army.morale / 150) *
      (0.6 + army.training / 200) *
      (0.9 + roll * 0.2)
  );
}

function defenderPower(city: City, leader: Officer | null, balance: Balance): number {
  // 无太守时按 50 统率兜底，避免守军完全失去组织度。
  const lead = leader?.stats.lead ?? 50;
  return Math.floor(
    Math.pow(city.garrison, 0.9) *
      (0.5 + lead / 100) *
      (0.5 + city.morale / 150) *
      (0.6 + city.training / 200) *
      (1 + city.defense / balance.combat.siegeDefenseDivisor)
  );
}

function lossRatio(ownPower: number, enemyPower: number, balance: Balance): number {
  const ratio = enemyPower / Math.max(1, ownPower);
  return Math.min(
    balance.combat.maxCasualty,
    Math.max(
      balance.combat.minCasualty,
      balance.combat.casualtySlope * Math.pow(ratio, balance.combat.casualtyExponent)
    )
  );
}

/** 结算一场攻打城池的战斗；调用方负责落盘城池/军团变更。 */
export function resolveBattle(context: BattleContext): BattleOutcome {
  const { army, city, attackerLeader, defenderLeader, balance, date } = context;
  const [rawRoll, nextRng] = nextFloat(context.rng);
  const randomRoll = Math.round(rawRoll * 100) / 100;

  const attackerTroops = troopTotal(army.troops);
  const defenderTroops = city.garrison;
  const atkPower = attackerPower(army, attackerLeader, randomRoll);
  const defPower = defenderPower(city, defenderLeader, balance);

  const attackerLossRatio = lossRatio(atkPower, defPower, balance);
  const defenderLossRatio = lossRatio(defPower, atkPower, balance);
  const attackerLosses = Math.min(attackerTroops, Math.floor(attackerTroops * attackerLossRatio));
  const defenderLosses = Math.min(defenderTroops, Math.floor(defenderTroops * defenderLossRatio));

  const winner: BattleReport['winner'] = atkPower > defPower ? 'attacker' : 'defender';
  const cityCaptured = winner === 'attacker';
  const attackerSurvivors = Math.max(0, attackerTroops - attackerLosses);
  const defenderSurvivors = cityCaptured ? 0 : Math.max(0, defenderTroops - defenderLosses);

  const lines = [
    `${attackerLeader.name}率 ${attackerTroops} 人抵达${city.name}，守军 ${defenderTroops} 人`,
    `战力：攻方 ${atkPower}（随机 ${randomRoll.toFixed(2)}） / 守方 ${defPower}`,
    `伤亡：攻方 ${attackerLosses}，守方 ${defenderLosses}`,
    cityCaptured
      ? `${city.name}陷落，改属${context.attackerFactionName}`
      : `${city.name}仍属${context.defenderFactionName}，攻方退回`
  ];

  const report: BattleReport = {
    id: `battle-${date.year}${date.month}-${city.id}-${army.id}`,
    date,
    cityId: city.id,
    cityName: city.name,
    attackerFactionId: army.factionId,
    attackerFactionName: context.attackerFactionName,
    defenderFactionId: city.factionId,
    defenderFactionName: context.defenderFactionName,
    attackerLeaderId: army.leaderId,
    attackerLeaderName: attackerLeader.name,
    defenderLeaderId: defenderLeader?.id ?? null,
    defenderLeaderName: defenderLeader?.name ?? null,
    attackerTroops,
    defenderTroops,
    attackerPower: atkPower,
    defenderPower: defPower,
    attackerLosses,
    defenderLosses,
    attackerSurvivors,
    defenderSurvivors,
    randomRoll,
    winner,
    cityCaptured,
    lines
  };

  return { report, rng: nextRng };
}
