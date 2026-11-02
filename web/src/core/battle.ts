/**
 * 战斗结算（P4-04a）：质量、兵种克制、三阶段消耗、阈值 + 概率城破。
 * 纯函数：不接触 GameState，只接收只读快照与随机数流，返回战报和推进后的 Rng。
 */
import type { Balance, Terrain } from '../data/schemas';
import { fork, nextFloat } from './rng';
import type {
  Army,
  BattleReport,
  BattleStageReport,
  City,
  GameDate,
  Officer,
  QualityMix,
  Rng,
  TroopMix
} from './types';

export type TroopKey = keyof TroopMix;
export type QualityKey = keyof QualityMix;

export const TROOP_KEYS: TroopKey[] = ['infantry', 'cavalry', 'archer', 'navy'];
export const QUALITY_KEYS: QualityKey[] = ['rookie', 'veteran', 'elite'];

const DEFAULT_QUALITY: Record<QualityKey, number> = { rookie: 0.85, veteran: 1, elite: 1.2 };
const DEFAULT_COUNTER = { advantage: 1.2, disadvantage: 0.85 };
const DEFAULT_APTITUDE = { S: 1.1, A: 1.05, B: 1, C: 0.9 };
const DEFAULT_CITY_DEFENSE_DIVISOR = 100;
const DEFAULT_STAGE = {
  rounds: 3,
  lossSlope: 0.08,
  lossExponent: 1.3,
  lossMin: 0.03,
  lossMax: 0.35,
  moraleLossBase: 3,
  moraleLossPerCasualty: 10,
  moraleGain: 1
};
const DEFAULT_BREAK = {
  morale: 30,
  defenderTroopRatio: 0.2,
  attackerTroopRatio: 0.3,
  overwhelmPowerRatio: 2.5,
  overwhelmDefenderRatio: 0.4
};
const DEFAULT_CAPTURE = {
  minChance: 0.6,
  maxChance: 0.9,
  powerWeight: 0.2,
  moraleWeight: 0.2,
  defenseWeight: 0.15
};

/** 地形缺省驻军/征兵兵种比例；后续可迁入 balance。 */
const TERRAIN_MIX: Record<Terrain, TroopMix> = {
  plain: { infantry: 0.6, cavalry: 0.25, archer: 0.15, navy: 0 },
  river: { infantry: 0.45, cavalry: 0.1, archer: 0.25, navy: 0.2 },
  hill: { infantry: 0.5, cavalry: 0.1, archer: 0.35, navy: 0.05 },
  mountain: { infantry: 0.5, cavalry: 0.05, archer: 0.45, navy: 0 },
  pass: { infantry: 0.55, cavalry: 0, archer: 0.45, navy: 0 },
  desert: { infantry: 0.4, cavalry: 0.4, archer: 0.2, navy: 0 }
};

const COUNTER_PREY: Record<Exclude<TroopKey, 'navy'>, TroopKey> = {
  cavalry: 'archer',
  archer: 'infantry',
  infantry: 'cavalry'
};
const COUNTER_PREDATOR: Record<Exclude<TroopKey, 'navy'>, TroopKey> = {
  cavalry: 'infantry',
  archer: 'cavalry',
  infantry: 'archer'
};

export function troopTotal(troops: TroopMix): number {
  return troops.infantry + troops.cavalry + troops.archer + troops.navy;
}

export function qualityTotal(quality: QualityMix): number {
  return quality.rookie + quality.veteran + quality.elite;
}

export function emptyTroops(): TroopMix {
  return { infantry: 0, cavalry: 0, archer: 0, navy: 0 };
}

export function emptyQuality(): QualityMix {
  return { rookie: 0, veteran: 0, elite: 0 };
}

/** 旧档/手工数据缺质量时全部按劲旅；不会被战斗改写。 */
export function normalizedQuality(quality: QualityMix | undefined, total: number): QualityMix {
  if (quality === undefined || qualityTotal(quality) !== total) {
    return { rookie: 0, veteran: Math.max(0, total), elite: 0 };
  }
  return { ...quality };
}

/** 按存活总数等比例缩放四兵种，余数按容量分配，保证总数精确且不超出原兵力。 */
export function scaleTroops(troops: TroopMix, survivors: number): TroopMix {
  const total = troopTotal(troops);
  if (total === 0 || survivors <= 0) {
    return emptyTroops();
  }
  const ratio = Math.min(1, survivors / total);
  const scaled: TroopMix = {
    infantry: Math.floor(troops.infantry * ratio),
    cavalry: Math.floor(troops.cavalry * ratio),
    archer: Math.floor(troops.archer * ratio),
    navy: Math.floor(troops.navy * ratio)
  };

  let remaining = Math.min(survivors, total) - troopTotal(scaled);
  for (const key of TROOP_KEYS) {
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

/** 与 scaleTroops 同步缩放质量数量。 */
export function scaleQuality(quality: QualityMix, survivors: number): QualityMix {
  const total = qualityTotal(quality);
  if (total === 0 || survivors <= 0) {
    return emptyQuality();
  }
  const ratio = Math.min(1, survivors / total);
  const scaled: QualityMix = {
    rookie: Math.floor(quality.rookie * ratio),
    veteran: Math.floor(quality.veteran * ratio),
    elite: Math.floor(quality.elite * ratio)
  };
  let remaining = Math.min(survivors, total) - qualityTotal(scaled);
  for (const key of QUALITY_KEYS) {
    if (remaining <= 0) {
      break;
    }
    const capacity = quality[key] - scaled[key];
    const add = Math.min(capacity, remaining);
    scaled[key] += add;
    remaining -= add;
  }
  return scaled;
}

/** 按比例从城池抽取兵种/质量；调用方负责从城池扣除。 */
export function proportionalMix(mix: TroopMix, total: number, sourceTotal: number): TroopMix {
  if (sourceTotal <= 0 || total <= 0) {
    return emptyTroops();
  }
  const ratio = Math.min(1, total / sourceTotal);
  const picked: TroopMix = {
    infantry: Math.floor(mix.infantry * ratio),
    cavalry: Math.floor(mix.cavalry * ratio),
    archer: Math.floor(mix.archer * ratio),
    navy: Math.floor(mix.navy * ratio)
  };
  let remaining = total - troopTotal(picked);
  for (const key of TROOP_KEYS) {
    if (remaining <= 0) {
      break;
    }
    const capacity = mix[key] - picked[key];
    const add = Math.min(capacity, remaining);
    picked[key] += add;
    remaining -= add;
  }
  return picked;
}

export function proportionalQuality(
  quality: QualityMix,
  total: number,
  sourceTotal: number
): QualityMix {
  if (sourceTotal <= 0 || total <= 0) {
    return emptyQuality();
  }
  const ratio = Math.min(1, total / sourceTotal);
  const picked: QualityMix = {
    rookie: Math.floor(quality.rookie * ratio),
    veteran: Math.floor(quality.veteran * ratio),
    elite: Math.floor(quality.elite * ratio)
  };
  let remaining = total - qualityTotal(picked);
  for (const key of QUALITY_KEYS) {
    if (remaining <= 0) {
      break;
    }
    const capacity = quality[key] - picked[key];
    const add = Math.min(capacity, remaining);
    picked[key] += add;
    remaining -= add;
  }
  return picked;
}

/** 按权重生成精确总数；余数补步兵。 */
export function weightedTroopMix(total: number, weights: Partial<TroopMix>): TroopMix {
  if (total <= 0) {
    return emptyTroops();
  }
  const mix: TroopMix = {
    infantry: Math.floor(total * (weights.infantry ?? 0)),
    cavalry: Math.floor(total * (weights.cavalry ?? 0)),
    archer: Math.floor(total * (weights.archer ?? 0)),
    navy: Math.floor(total * (weights.navy ?? 0))
  };
  mix.infantry += total - troopTotal(mix);
  return mix;
}

export function defaultTroopMix(
  total: number,
  terrain: Terrain,
  balance?: Balance,
  kind: 'initial' | 'recruit' = 'initial'
): TroopMix {
  if (total <= 0) {
    return emptyTroops();
  }
  const config = balance?.combat.terrain?.[terrain];
  const configured = kind === 'recruit' ? config?.recruitMix : config?.initialMix;
  const weights = configured ?? TERRAIN_MIX[terrain] ?? TERRAIN_MIX.plain;
  const mix: TroopMix = {
    infantry: Math.floor(total * weights.infantry),
    cavalry: Math.floor(total * weights.cavalry),
    archer: Math.floor(total * weights.archer),
    navy: Math.floor(total * weights.navy)
  };
  mix.infantry += total - troopTotal(mix);
  return mix;
}

/** 旧档/手工构造的城池缺省兵种构成，按地形分配。 */
export function cityGarrisonMix(city: City, balance?: Balance): TroopMix {
  if (city.garrisonMix !== undefined && troopTotal(city.garrisonMix) === city.garrison) {
    return city.garrisonMix;
  }
  return defaultTroopMix(city.garrison, city.terrain, balance, 'initial');
}

export function cityGarrisonQuality(city: City): QualityMix {
  return normalizedQuality(city.garrisonQuality, city.garrison);
}

export function armyQuality(army: Army): QualityMix {
  return normalizedQuality(army.quality, troopTotal(army.troops));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function qualityFactor(quality: QualityMix, balance: Balance): number {
  const total = qualityTotal(quality);
  if (total === 0) {
    return 0;
  }
  const config = balance.combat.quality ?? DEFAULT_QUALITY;
  return (
    (quality.rookie * config.rookie +
      quality.veteran * config.veteran +
      quality.elite * config.elite) /
    total
  );
}

function aptitudeFactor(leader: Officer | null, key: TroopKey, balance: Balance): number {
  if (leader === null) {
    return 1;
  }
  const config = balance.combat.aptitude ?? DEFAULT_APTITUDE;
  return config[leader.troopApt[key]] ?? 1;
}

function terrainFactor(terrain: Terrain, key: TroopKey, balance: Balance): number {
  return balance.combat.terrain?.[terrain]?.[key] ?? 1;
}

/** 兵种克制 + 地形 + 适性的加权系数。 */
export function mixFactor(
  ownMix: TroopMix,
  enemyMix: TroopMix,
  terrain: Terrain,
  leader: Officer | null,
  balance: Balance
): number {
  const ownTotal = troopTotal(ownMix);
  const enemyTotal = troopTotal(enemyMix);
  if (ownTotal <= 0 || enemyTotal <= 0) {
    return 1;
  }
  const counter = balance.combat.counter ?? DEFAULT_COUNTER;
  let weighted = 0;
  for (const key of TROOP_KEYS) {
    const ownShare = ownMix[key] / ownTotal;
    if (ownShare === 0) {
      continue;
    }
    let matchup = 1;
    if (key !== 'navy') {
      const prey = COUNTER_PREY[key];
      const predator = COUNTER_PREDATOR[key];
      const preyShare = enemyMix[prey] / enemyTotal;
      const predatorShare = enemyMix[predator] / enemyTotal;
      matchup =
        1 + (counter.advantage - 1) * preyShare - (1 - counter.disadvantage) * predatorShare;
    }
    matchup = clamp(matchup, 0.6, 1.4);
    weighted +=
      ownShare *
      matchup *
      terrainFactor(terrain, key, balance) *
      aptitudeFactor(leader, key, balance);
  }
  return weighted;
}

export function effectiveTroops(
  total: number,
  quality: QualityMix,
  ownMix: TroopMix,
  enemyMix: TroopMix,
  terrain: Terrain,
  leader: Officer | null,
  balance: Balance
): number {
  if (total <= 0) {
    return 0;
  }
  return (
    total * qualityFactor(quality, balance) * mixFactor(ownMix, enemyMix, terrain, leader, balance)
  );
}

/** 未知/缺省阵法回落到鱼鳞，避免旧档或手工数据让结算崩溃。 */
export function formationConfig(
  balance: Balance,
  id: string | undefined
): {
  name: string;
  attack: number;
  defense: number;
} {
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

/**
 * 攻方战力；roll 为 0..1 的随机系数，预估与结算共用。
 * `policyAttack` 为势力政策 attack 修正（府兵制/募兵制）；缺省 0 → 与接入前完全一致。
 */
export function attackerPower(
  army: Army,
  leader: Officer,
  balance: Balance,
  roll: number,
  morale: number = army.morale,
  enemyMix: TroopMix = { infantry: 1, cavalry: 0, archer: 0, navy: 0 },
  terrain: Terrain = 'plain',
  policyAttack = 0
): number {
  const formation = formationConfig(balance, army.formation);
  const tactic = tacticMultipliers(balance, army.tactics ?? []);
  const quality = armyQuality(army);
  const effective = effectiveTroops(
    troopTotal(army.troops),
    quality,
    army.troops,
    enemyMix,
    terrain,
    leader,
    balance
  );
  const factionAttack = balance.combat.factionModifiers?.[army.factionId]?.attack ?? 1;
  return Math.floor(
    Math.pow(effective, 0.9) *
      factionAttack *
      (1 + policyAttack) *
      (0.5 + leader.stats.lead / 100) *
      (1 + leader.stats.might / 500) *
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
  morale: number = city.morale,
  attackerMix: TroopMix = { infantry: 1, cavalry: 0, archer: 0, navy: 0 },
  /** 势力政策 defense 修正（府兵制/筑城）；缺省 0 → 与接入前完全一致。 */
  policyDefense = 0
): number {
  const lead = leader?.stats.lead ?? 50;
  const formation = formationConfig(balance, 'square');
  const mix = cityGarrisonMix(city, balance);
  const effective = effectiveTroops(
    city.garrison,
    cityGarrisonQuality(city),
    mix,
    attackerMix,
    city.terrain,
    leader,
    balance
  );
  const terrainDefense = balance.combat.terrain?.[city.terrain]?.defense ?? 1;
  const divisor = balance.combat.cityDefenseDivisor ?? DEFAULT_CITY_DEFENSE_DIVISOR;
  const factionDefense = balance.combat.factionModifiers?.[city.factionId]?.defense ?? 1;
  return Math.floor(
    Math.pow(effective, 0.9) *
      factionDefense *
      (1 + policyDefense) *
      (0.5 + lead / 100) *
      (1 + (leader?.stats.intel ?? 50) / 1000) *
      (0.5 + clamp(morale, 0, 100) / 150) *
      (0.6 + city.training / 200) *
      formation.defense *
      terrainDefense *
      (1 + city.defense / divisor) *
      siegeDefenseMultiplier(city, balance)
  );
}

export interface BattleContext {
  balance: Balance;
  rng: Rng;
  date: GameDate;
  army: Army;
  city: City;
  attackerLeader: Officer;
  defenderLeader: Officer | null;
  defenderOfficers?: Officer[];
  attackerFactionName: string;
  defenderFactionName: string;
  /**
   * 势力政策战斗修正（P2-06 接入）：`attack` 作用于攻方、`defense` 作用于守方。
   * 缺省 0 → 与接入前完全一致；战前预估与结算必须传同一组值，否则预估会骗人。
   */
  policyAttack?: number;
  policyDefense?: number;
}

export interface BattleOutcome {
  report: BattleReport;
  rng: Rng;
}

export interface BattlePowers {
  attackerPower: number;
  defenderPower: number;
}

export function battlePowers(
  context: BattleContext,
  roll: number,
  attackerMorale: number = context.army.morale,
  defenderMorale: number = context.city.morale
): BattlePowers {
  const defenderMix = cityGarrisonMix(context.city, context.balance);
  return {
    attackerPower: attackerPower(
      context.army,
      context.attackerLeader,
      context.balance,
      roll,
      attackerMorale,
      defenderMix,
      context.city.terrain,
      context.policyAttack ?? 0
    ),
    defenderPower: defenderPower(
      context.city,
      context.defenderLeader,
      context.balance,
      defenderMorale,
      context.army.troops,
      context.policyDefense ?? 0
    )
  };
}

function stageLossRatio(ownPower: number, enemyPower: number, balance: Balance): number {
  const config = balance.combat.stage ?? DEFAULT_STAGE;
  const ratio = enemyPower / Math.max(1, ownPower);
  return clamp(
    config.lossSlope * Math.pow(ratio, config.lossExponent),
    config.lossMin,
    config.lossMax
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
  return `单挑：${attackerLeader.name} ${attackerScore.toFixed(1)} vs ${defenderLeader.name} ${defenderScore.toFixed(1)}，${winner === 'attacker' ? attackerLeader.name : defenderLeader.name}胜`;
}

export function captureChanceOf(
  attackerPowerValue: number,
  defenderPowerValue: number,
  defenderMorale: number,
  city: City,
  balance: Balance
): number {
  const config = balance.combat.capture ?? DEFAULT_CAPTURE;
  const divisor = balance.combat.cityDefenseDivisor ?? DEFAULT_CITY_DEFENSE_DIVISOR;
  return clamp(
    0.5 +
      config.powerWeight * (attackerPowerValue / Math.max(1, defenderPowerValue) - 1) +
      config.moraleWeight * (1 - defenderMorale / 100) -
      config.defenseWeight * (city.defense / divisor),
    config.minChance,
    config.maxChance
  );
}

/** 结算一场攻打城池的战斗；调用方负责落盘城池/军团/俘虏变更。 */
export function resolveBattle(context: BattleContext): BattleOutcome {
  const { army, city, attackerLeader, defenderLeader, balance, date } = context;
  let rng = context.rng;
  let attackerMorale = army.morale;
  let defenderMorale = city.morale;
  let duel: BattleReport['duel'] = null;
  const lines: string[] = [];
  const stages: BattleStageReport[] = [];
  const initialTroops = troopTotal(army.troops);
  const initialGarrison = city.garrison;
  let attackerRemaining = initialTroops;
  let defenderRemaining = initialGarrison;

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

  const stageConfig = balance.combat.stage ?? DEFAULT_STAGE;
  const breakConfig = balance.combat.break ?? DEFAULT_BREAK;
  const initialPowers = battlePowers(context, 0.5, attackerMorale, defenderMorale);
  let attackerBroken = false;
  let defenderBroken = false;
  let lastPowers: BattlePowers = { attackerPower: 0, defenderPower: 0 };
  let finalRoll = 0.5;

  for (let round = 1; round <= stageConfig.rounds; round += 1) {
    attackerBroken =
      attackerRemaining <= 0 ||
      attackerMorale <= breakConfig.morale ||
      attackerRemaining <= initialTroops * breakConfig.attackerTroopRatio;
    defenderBroken =
      defenderRemaining <= 0 ||
      defenderMorale <= breakConfig.morale ||
      defenderRemaining <= initialGarrison * breakConfig.defenderTroopRatio;
    if (attackerBroken || defenderBroken) {
      break;
    }

    const roundArmy: Army = {
      ...army,
      troops: scaleTroops(army.troops, attackerRemaining),
      morale: attackerMorale
    };
    const roundCity: City = { ...city, garrison: defenderRemaining, morale: defenderMorale };
    const [rawRoll, nextRng] = nextFloat(rng);
    rng = nextRng;
    finalRoll = rawRoll;
    const powers = battlePowers(
      { ...context, army: roundArmy, city: roundCity },
      rawRoll,
      attackerMorale,
      defenderMorale
    );
    lastPowers = powers;
    const atkLossRatio = stageLossRatio(powers.attackerPower, powers.defenderPower, balance);
    const defLossRatio = stageLossRatio(powers.defenderPower, powers.attackerPower, balance);
    const attackerLoss = Math.min(attackerRemaining, Math.floor(attackerRemaining * atkLossRatio));
    const defenderLoss = Math.min(defenderRemaining, Math.floor(defenderRemaining * defLossRatio));
    attackerRemaining = Math.max(0, attackerRemaining - attackerLoss);
    defenderRemaining = Math.max(0, defenderRemaining - defenderLoss);

    const attackerWinsRound = powers.attackerPower > powers.defenderPower;
    const loserLossRatio = attackerWinsRound ? defLossRatio : atkLossRatio;
    const moraleLoss =
      stageConfig.moraleLossBase + stageConfig.moraleLossPerCasualty * loserLossRatio;
    if (attackerWinsRound) {
      attackerMorale = clamp(attackerMorale + stageConfig.moraleGain, 0, 100);
      defenderMorale = clamp(defenderMorale - moraleLoss, 0, 100);
    } else {
      defenderMorale = clamp(defenderMorale + stageConfig.moraleGain, 0, 100);
      attackerMorale = clamp(attackerMorale - moraleLoss, 0, 100);
    }

    stages.push({
      round,
      attackerLosses: attackerLoss,
      defenderLosses: defenderLoss,
      attackerMorale,
      defenderMorale,
      note: attackerWinsRound ? '攻方在消耗中占优' : '守方在消耗中占优'
    });

    attackerBroken =
      attackerRemaining <= 0 ||
      attackerMorale <= breakConfig.morale ||
      attackerRemaining <= initialTroops * breakConfig.attackerTroopRatio;
    defenderBroken =
      defenderRemaining <= 0 ||
      defenderMorale <= breakConfig.morale ||
      defenderRemaining <= initialGarrison * breakConfig.defenderTroopRatio;
  }

  if (lastPowers.attackerPower === 0 && lastPowers.defenderPower === 0) {
    lastPowers = battlePowers(context, 0.5, attackerMorale, defenderMorale);
  }

  if (
    !defenderBroken &&
    lastPowers.attackerPower >=
      lastPowers.defenderPower * (breakConfig.overwhelmPowerRatio ?? 2.5) &&
    defenderRemaining <= initialGarrison * (breakConfig.overwhelmDefenderRatio ?? 0.4)
  ) {
    defenderBroken = true;
    stages.push({
      round: stages.length + 1,
      attackerLosses: 0,
      defenderLosses: 0,
      attackerMorale,
      defenderMorale,
      note: '守军阵线崩溃'
    });
  }

  const captureChance = captureChanceOf(
    lastPowers.attackerPower,
    lastPowers.defenderPower,
    defenderMorale,
    city,
    balance
  );
  const [captureRoll, nextRng] = nextFloat(rng);
  rng = nextRng;
  const cityCaptured =
    defenderRemaining <= 0 || (defenderBroken && !attackerBroken && captureRoll < captureChance);
  let outcome: BattleReport['outcome'];
  if (cityCaptured) {
    outcome = 'captured';
  } else if (attackerBroken) {
    outcome = 'retreat';
  } else if (defenderBroken) {
    outcome = 'repelled';
  } else {
    outcome = army.siegeOnFailure === true && army.food > 0 ? 'siege' : 'retreat';
  }

  const winner: BattleReport['winner'] = cityCaptured ? 'attacker' : 'defender';
  const attackerLosses = Math.max(0, initialTroops - attackerRemaining);
  const defenderLosses = Math.max(0, initialGarrison - defenderRemaining);
  const attackerSurvivors = attackerRemaining;
  const defenderSurvivors = cityCaptured ? 0 : defenderRemaining;
  const formation = formationConfig(balance, army.formation);
  const tacticNames = (army.tactics ?? [])
    .map((id) => balance.combat.tactics[id]?.name ?? id)
    .join('、');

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
    `${attackerLeader.name}率 ${initialTroops} 人抵达${city.name}，守军 ${initialGarrison} 人`
  );
  lines.push(
    `阵法：${formation.name}${tacticNames === '' ? '' : `；战法：${tacticNames}`}`,
    `三阶段：接战 → ${stages.length} 回合消耗 → ${
      outcome === 'captured' ? '城破' : outcome === 'siege' ? '围城' : '撤退'
    }`,
    `战力：攻方 ${lastPowers.attackerPower}（随机 ${finalRoll.toFixed(2)}） / 守方 ${lastPowers.defenderPower}`,
    `城破概率：${(captureChance * 100).toFixed(0)}%（抽签 ${captureRoll.toFixed(2)}）`,
    `伤亡：攻方 ${attackerLosses}，守方 ${defenderLosses}`,
    cityCaptured
      ? `${city.name}陷落，改属${context.attackerFactionName}`
      : `${city.name}仍属${context.defenderFactionName}，攻方${outcome === 'siege' ? '围城' : '退回'}`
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
    attackerTroops: initialTroops,
    defenderTroops: initialGarrison,
    attackerPower: initialPowers.attackerPower,
    defenderPower: initialPowers.defenderPower,
    attackerLosses,
    defenderLosses,
    attackerSurvivors,
    defenderSurvivors,
    randomRoll: finalRoll,
    winner,
    cityCaptured,
    formation: army.formation ?? 'fish_scale',
    tactics: [...(army.tactics ?? [])],
    duel,
    // 士气写回 GameState（city/army.morale）前必须规整为整数：战斗内部保留浮点精度，
    // 但存档 schema 的 morale 是 int，浮点值会让读档 fail-closed（P5-04 修的 P0）。
    attackerMorale: Math.round(attackerMorale),
    defenderMorale: Math.round(defenderMorale),
    capturedOfficerIds,
    siegeLevel: city.siege,
    lines,
    attackerQuality: armyQuality(army),
    defenderQuality: cityGarrisonQuality(city),
    attackerMix: { ...army.troops },
    defenderMix: cityGarrisonMix(city, balance),
    attackerEffectiveTroops: Math.round(
      effectiveTroops(
        initialTroops,
        armyQuality(army),
        army.troops,
        cityGarrisonMix(city, balance),
        city.terrain,
        attackerLeader,
        balance
      )
    ),
    defenderEffectiveTroops: Math.round(
      effectiveTroops(
        initialGarrison,
        cityGarrisonQuality(city),
        cityGarrisonMix(city, balance),
        army.troops,
        city.terrain,
        defenderLeader,
        balance
      )
    ),
    winChance: clamp(
      0.5 + (lastPowers.attackerPower / Math.max(1, lastPowers.defenderPower) - 1) * 0.35,
      0.05,
      0.95
    ),
    captureChance,
    captureRoll,
    outcome,
    stages
  };

  return { report, rng };
}
