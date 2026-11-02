/**
 * 经济结算（GAME_DESIGN §5.1 收入公式，调参只改 balance.json）。
 * 纯函数：settleCity 返回新城池，不突变输入；forecast 与 settle 共用同一公式（验收：预览=结算）。
 */
import type { Balance, City, Faction } from '../data/schemas';
import { NO_MODIFIERS, applyRatio, modifiersOf, type ModifierSet } from './modifiers';
import type { GameState } from './types';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export function seasonOfMonth(month: number): Season {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export interface CityMonthForecast {
  foodDelta: number;
  goldDelta: number;
}

/**
 * 单城月度收支预测（GAME_DESIGN §5.1）。
 *
 * `modifiers` 为势力政策修正（P2-06 接入）：不传即等价于「无政策」，
 * 保证预览、检查清单与未接政策时的既有数值完全一致。
 * **预览与结算必须传同一份修正**，否则「预览 = 结算」的验收会破。
 */
export function forecastCityMonth(
  city: City,
  balance: Balance,
  season: Season,
  modifiers: ModifierSet = NO_MODIFIERS
): CityMonthForecast {
  const seasonCoeff = balance.seasonCoeff[season];
  const pop = city.population / 10000; // 万人
  // 民心修正（%）：tax_cut/benevolent 等直接加在民心项上，作用到粮产。
  const moraleFactor = 0.6 + city.morale / 250 + modifiers.morale / 100;
  const orderFactor = 0.6 + city.order / 250 + modifiers.order / 100;
  const foodDelta = Math.floor(
    applyRatio(
      city.agriculture * pop * balance.income.foodPerAgrPop * seasonCoeff * moraleFactor,
      modifiers.foodIncome
    )
  );
  const goldDelta = Math.floor(
    applyRatio(
      city.commerce * pop * balance.income.goldPerComPop * orderFactor,
      modifiers.goldIncome
    )
  );
  return { foodDelta, goldDelta };
}

/** 兵力月度粮耗（GAME_DESIGN §5.1：兵力 / 10），驻军与行军共用。 */
export function troopFoodCost(troops: number): number {
  return Math.floor(troops / 10);
}

/** 驻军月度粮耗。 */
export function garrisonFoodCost(city: City): number {
  return troopFoodCost(city.garrison);
}

/** 城池兵役上限；当前可征兵役由 City.manpower 保存。 */
export function manpowerCap(city: City, balance: Balance): number {
  const config = balance.cityAction;
  const popWan = city.population / 10000;
  return Math.max(
    0,
    Math.floor(
      popWan * config.servicePerTenThousand * (0.5 + city.morale / config.serviceMoraleDivisor)
    )
  );
}

/** 单城月度结算：应用收支、人口增长、民心自然波动，返回新城池。 */
export function settleCity(
  city: City,
  balance: Balance,
  season: Season,
  modifiers: ModifierSet = NO_MODIFIERS
): City {
  const { foodDelta, goldDelta } = forecastCityMonth(city, balance, season, modifiers);
  const garrisonCost = garrisonFoodCost(city);

  const food = Math.max(0, city.food + foodDelta - garrisonCost);
  const gold = Math.max(0, city.gold + goldDelta);

  // 人口自然增长：温和正反馈（民心高增长快），受 populationGrowth 政策修正。
  const popGrowth = Math.floor(
    applyRatio(city.population * 0.001 * (0.5 + city.morale / 200), modifiers.populationGrowth)
  );
  const population = Math.max(0, city.population + popGrowth);

  // 民心向 60 缓慢回归；morale 修正按月直接加减（如仁政 +5、盐铁专卖 -3）。
  const morale = clamp(
    city.morale + Math.round((60 - city.morale) * 0.02) + Math.round(modifiers.morale),
    0,
    100
  );

  const cap = manpowerCap(city, balance);
  const available = Math.max(0, cap - city.garrison);
  const currentManpower = city.manpower ?? available;
  const regen = Math.floor(cap * (balance.cityAction.manpowerRegen ?? 0.05));
  const manpower = Math.min(available, currentManpower + regen);

  return { ...city, food, gold, population, morale, manpower };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 全城月度结算汇总，返回各城结算结果（与城池数同序）。 */
export function settleMonth(state: GameState, balance: Balance): City[] {
  const season = seasonOfMonth(state.date.month);
  return Object.values(state.cities).map((city) =>
    settleCity(city, balance, season, modifiersOf(state, city.factionId, balance))
  );
}

/** 势力马匹月度恢复；没有 factionTraits 的势力保持原值。 */
export function replenishFactionHorses(
  factions: Record<string, Faction>,
  balance: Balance
): Record<string, Faction> {
  return Object.fromEntries(
    Object.entries(factions).map(([id, faction]) => {
      const trait = balance.factionTraits?.[id];
      if (trait === undefined) {
        return [id, faction];
      }
      const current = faction.horses ?? 0;
      return [
        id,
        {
          ...faction,
          horses: Math.min(trait.horseCap, current + trait.horseRegen)
        }
      ];
    })
  );
}
