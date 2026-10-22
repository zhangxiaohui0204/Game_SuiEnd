/**
 * 战斗结算（P1-09 起，P2-04 扩展阵法/战法/单挑/俘获/围攻）。
 * 纯函数：不接触 GameState，只接收只读快照与随机数流，返回战报和推进后的 Rng。
 * 战力函数是唯一入口，resolveBattle 与 military.estimateBattle 共用。
 */
import type { Balance } from '../data/schemas';
import { fork, nextFloat } from './rng';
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
  /** 可俘获的守城武将（调用方已过滤君主/军团任职/俘虏）。 */
  defenderOfficers?: Officer[];
  attackerFactionName: string;
  defenderFactionName: string;
}

export interface BattleOutcome {
  report: BattleReport;
  rng: Rng;
}

export interface BattlePowers {
  attackerPower: number;
  defenderPower: number;
}

interface FormationConfig {
  name: string;
  attack: number;
  defense: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 未知/缺省阵法回落到鱼鳞，避免旧档或手工数据让结算崩溃。 */
export function formationConfig(balance: Balance, id: string | undefined): FormationConfig {
  const fallback = balance.combat.formations['fish_scale'];
  return (
    (id === undefined ? undefined : balance.combat.formations[id]) ??
    fallback ?? { name: id ?? '未知', attack: 1, defense: 1 }
  );
}

function tacticMultipliers(
  balance: Balance,
  tactics: readonly string[]
): { attack: number; defense: number } {
  let attack = 1;
  let defense = 1;
  for (const id of tactics) {
    const config = balance.combat.tactics[id];
    if (config !== undefined) {
      attack *= config.attack;
      defense *= config.defense;
    }
  }
  return { attack, defense };
}

function siegeDefenseMultiplier(city: City, balance: Balance): number {
  const level = clamp(city.siege, 0, balance.combat.siegeMaxLevel);
  return Math.max(0.5, 1 - level * balance.combat.siegePenaltyPerLevel);
}

/** 攻方战力；roll 为 0..1 的随机系数，预估与结算共用。 */
export function attackerPower(
  army: Army,
  leader: Officer,
  balance: Balance,
  roll: number,
  morale: number = army.morale
): number {
  const formation = formationConfig(balance, army.formation);
  const tactic = tacticMultipliers(balance, army.tactics ?? []);
  return Math.floor(
    Math.pow(troopTotal(army.troops), 0.9) *
      (0.5 + leader.stats.lead / 100) *
      (0.5 + clamp(morale, 0, 100) / 150) *
      (0.6 + army.training / 200) *
      formation.attack *
      tactic.attack *
      (0.9 + clamp(roll, 0, 1) * 0.2)
  );
}

/** 守方战力；守将缺省按 50 统率兜底，围城等级降低城防加成。 */
export function defenderPower(
  city: City,
  leader: Officer | null,
  balance: Balance,
  morale: number = city.morale
): number {
  const lead = leader?.stats.lead ?? 50;
  const formation = formationConfig(balance, 'square');
  return Math.floor(
    Math.pow(city.garrison, 0.9) *
      (0.5 + lead / 100) *
      (0.5 + clamp(morale, 0, 100) / 150) *
      (0.6 + city.training / 200) *
      formation.defense *
      (1 + city.defense / balance.combat.siegeDefenseDivisor) *
      siegeDefenseMultiplier(city, balance)
  );
}

/** 统一战力入口：预估与结算都通过这里，避免两套公式漂移。 */
export function battlePowers(
  context: BattleContext,
  roll: number,
  attackerMorale: number = context.army.morale,
  defenderMorale: number = context.city.morale
): BattlePowers {
  return {
    attackerPower: attackerPower(
      context.army,
      context.attackerLeader,
      context.balance,
      roll,
      attackerMorale
    ),
    defenderPower: defenderPower(
      context.city,
      context.defenderLeader,
      context.balance,
      defenderMorale
    )
  };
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

/** 独立随机流：写回 forks 计数器，不消耗主 counter。 */
function rollFork(rng: Rng, label: string): [number, Rng] {
  const forked = fork(rng, label);
  const [value, advanced] = nextFloat(forked);
  return [value, { ...rng, forks: { ...rng.forks, [label]: advanced.counter } }];
}

function duelLine(
  attackerLeader: Officer,
  defenderLeader: Officer,
  winner: 'attacker' | 'defender',
  attackerScore: number,
  defenderScore: number
): string {
  return `单挑：${attackerLeader.name} ${attackerScore.toFixed(1)} vs ${defenderLeader.name} ${defenderScore.toFixed(
    1
  )}，${winner === 'attacker' ? attackerLeader.name : defenderLeader.name}胜`;
}

/** 结算一场攻打城池的战斗；调用方负责落盘城池/军团/俘虏变更。 */
export function resolveBattle(context: BattleContext): BattleOutcome {
  const { army, city, attackerLeader, defenderLeader, balance, date } = context;
  let rng = context.rng;
  let attackerMorale = army.morale;
  let defenderMorale = city.morale;
  let duel: BattleReport['duel'] = null;
  const lines: string[] = [];

  if (
    army.duel === true &&
    defenderLeader !== null &&
    attackerLeader.stats.might >= balance.combat.duelMinMight &&
    defenderLeader.stats.might >= balance.combat.duelMinMight
  ) {
    const [roll, nextRng] = rollFork(rng, `battle.duel.${army.id}`);
    rng = nextRng;
    const attackerScore = Math.round((attackerLeader.stats.might + roll * 20) * 10) / 10;
    const defenderScore = Math.round((defenderLeader.stats.might + (1 - roll) * 20) * 10) / 10;
    const winner: 'attacker' | 'defender' =
      attackerScore >= defenderScore ? 'attacker' : 'defender';
    if (winner === 'attacker') {
      attackerMorale = clamp(attackerMorale + balance.combat.duelMoraleWin, 0, 100);
      defenderMorale = clamp(defenderMorale - balance.combat.duelMoraleLoss, 0, 100);
    } else {
      attackerMorale = clamp(attackerMorale - balance.combat.duelMoraleLoss, 0, 100);
      defenderMorale = clamp(defenderMorale + balance.combat.duelMoraleWin, 0, 100);
    }
    duel = { winner, attackerScore, defenderScore };
    lines.push(duelLine(attackerLeader, defenderLeader, winner, attackerScore, defenderScore));
  }

  const [rawRoll, nextRng] = nextFloat(rng);
  rng = nextRng;
  const randomRoll = Math.round(rawRoll * 100) / 100;
  const powers = battlePowers(context, rawRoll, attackerMorale, defenderMorale);
  const atkPower = powers.attackerPower;
  const defPower = powers.defenderPower;

  const formation = formationConfig(balance, army.formation);
  const tactic = tacticMultipliers(balance, army.tactics ?? []);
  const tacticNames = (army.tactics ?? [])
    .map((id) => balance.combat.tactics[id]?.name ?? id)
    .join('、');
  const attackerTroops = troopTotal(army.troops);
  const defenderTroops = city.garrison;

  const attackerLossRatio = lossRatio(
    atkPower * formation.defense * tactic.defense,
    defPower,
    balance
  );
  const defenderLossRatio = lossRatio(defPower, atkPower, balance);
  const attackerLosses = Math.min(attackerTroops, Math.floor(attackerTroops * attackerLossRatio));
  const defenderLosses = Math.min(defenderTroops, Math.floor(defenderTroops * defenderLossRatio));

  const winner: BattleReport['winner'] = atkPower > defPower ? 'attacker' : 'defender';
  const cityCaptured = winner === 'attacker';
  const attackerSurvivors = Math.max(0, attackerTroops - attackerLosses);
  const defenderSurvivors = cityCaptured ? 0 : Math.max(0, defenderTroops - defenderLosses);

  const capturedOfficerIds: string[] = [];
  if (cityCaptured) {
    const candidates = (context.defenderOfficers ?? []).filter(
      (officer) =>
        officer.alive && officer.factionId === city.factionId && officer.cityId === city.id
    );
    for (const officer of [...candidates].sort((a, b) => a.id.localeCompare(b.id))) {
      const chance = clamp(
        balance.combat.captureBase +
          ((attackerLeader.stats.might - officer.stats.might) / 100) *
            balance.combat.captureMightWeight +
          city.siege * balance.combat.captureSiegeBonus,
        0,
        balance.combat.captureMax
      );
      const [roll, captureRng] = rollFork(rng, `battle.capture.${officer.id}`);
      rng = captureRng;
      if (roll < chance) {
        capturedOfficerIds.push(officer.id);
      }
    }
  }

  lines.unshift(
    `${attackerLeader.name}率 ${attackerTroops} 人抵达${city.name}，守军 ${defenderTroops} 人`
  );
  lines.push(
    `阵法：${formation.name}${tacticNames === '' ? '' : `；战法：${tacticNames}`}`,
    `战力：攻方 ${atkPower}（随机 ${randomRoll.toFixed(2)}） / 守方 ${defPower}`,
    `伤亡：攻方 ${attackerLosses}，守方 ${defenderLosses}`,
    cityCaptured
      ? `${city.name}陷落，改属${context.attackerFactionName}`
      : `${city.name}仍属${context.defenderFactionName}，攻方退回`
  );
  if (capturedOfficerIds.length > 0) {
    lines.push(`俘获：${capturedOfficerIds.length} 人`);
  }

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
    formation: army.formation ?? 'fish_scale',
    tactics: [...(army.tactics ?? [])],
    duel,
    attackerMorale,
    defenderMorale,
    capturedOfficerIds,
    siegeLevel: city.siege,
    lines
  };

  return { report, rng };
}
