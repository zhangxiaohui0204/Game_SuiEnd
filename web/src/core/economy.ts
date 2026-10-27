/**
 * 经济结算（GAME_DESIGN §5.1 收入公式，调参只改 balance.json）。
 * 纯函数：settleCity 返回新城池，不突变输入；forecast 与 settle 共用同一公式（验收：预览=结算）。
 */
import type { Balance, City, Faction } from '../data/schemas';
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

/** 单城月度收支预测（GAME_DESIGN §5.1）。 */
export function forecastCityMonth(city: City, balance: Balance, season: Season): CityMonthForecast {
  const seasonCoeff = balance.seasonCoeff[season];
  const pop = city.population / 10000; // 万人
  const foodDelta = Math.floor(
    city.agriculture * pop * balance.income.foodPerAgrPop * seasonCoeff * (0.6 + city.morale / 250)
  );
  const goldDelta = Math.floor(
    city.commerce * pop * balance.income.goldPerComPop * (0.6 + city.order / 250)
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
export function settleCity(city: City, balance: Balance, season: Season): City {
  const { foodDelta, goldDelta } = forecastCityMonth(city, balance, season);
  const garrisonCost = garrisonFoodCost(city);

  const food = Math.max(0, city.food + foodDelta - garrisonCost);
  const gold = Math.max(0, city.gold + goldDelta);

  // 人口自然增长：温和正反馈（民心高增长快）
  const popGrowth = Math.floor(city.population * 0.001 * (0.5 + city.morale / 200));
  const population = Math.max(0, city.population + popGrowth);

  // 民心向 60 缓慢回归
  const morale = clamp(city.morale + Math.round((60 - city.morale) * 0.02), 0, 100);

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
  return Object.values(state.cities).map((city) => settleCity(city, balance, season));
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
