/**
 * 边境情势（P5-03 玩家反馈补强）：把「邻城敌军兵力 vs 我方守备」做成纯派生情报，
 * 让玩家在做内政、结束回合之前就能判断哪座城可能被打，而不是等结算后的战报。
 *
 * 纯派生：不写 GameState、不消耗随机数、不影响确定性。
 * 兵力口径 = 城 garrison + 驻守军团（stance 'defend' 且 fromCityId 为本城）；
 * createArmy 已把编成兵力从 garrison 扣走，两者相加不会重复计数。
 * 精度沿用 P2-11 情报等级：0 级无线索；1 级只给风险研判；2 级起才给精确兵力。
 *
 * 口径局限：只统计**接壤**邻城。两跳外的敌军集结不在本派生结果里，
 * 由既有 HUD「敌军来袭」条 / 地图告警环（core/threat.ts）兜底。
 */
import { troopTotal } from './battle';
import { intelLevel } from './intel';
import type { GameState } from './types';

export type BorderRisk = 'high' | 'medium' | 'low' | 'unknown';

/** 风险排序权重；导出给检查清单与 UI 复用同一口径。 */
export const RISK_WEIGHT: Record<BorderRisk, number> = {
  high: 3,
  medium: 2,
  low: 1,
  unknown: 0
};

export interface BorderThreat {
  /** 己方城池。 */
  cityId: string;
  cityName: string;
  /** 接壤的敌方城池。 */
  enemyCityId: string;
  enemyCityName: string;
  enemyFactionId: string;
  enemyFactionName: string;
  /** P2-11 情报等级 0–3。 */
  intelLevel: number;
  /** 情报等级 ≥2 时给出精确兵力，否则为 null（避免把 1 级情报变成透视）。 */
  enemyTroops: number | null;
  /** 我方守备 = 驻军 + 在城驻守军团。 */
  ownTroops: number;
  /** 敌方 / 我方兵力比，保留一位小数；我方无兵时为 null。 */
  ratio: number | null;
  risk: BorderRisk;
}

const HIGH_RATIO = 2;
const MEDIUM_RATIO = 1.2;

/** 城内可投入防守的兵力：驻军 + 驻守本城的军团（行军/围城中的不计）。 */
function defendersAt(state: GameState, cityId: string, factionId: string): number {
  const city = state.cities[cityId];
  let total = city === undefined ? 0 : city.garrison;
  for (const army of Object.values(state.armies)) {
    if (army.factionId === factionId && army.stance === 'defend' && army.fromCityId === cityId) {
      total += troopTotal(army.troops);
    }
  }
  return total;
}

function riskOf(intel: number, own: number, enemy: number): BorderRisk {
  if (intel <= 0) {
    return 'unknown';
  }
  if (own <= 0) {
    return enemy > 0 ? 'high' : 'low';
  }
  const ratio = enemy / own;
  if (ratio >= HIGH_RATIO) {
    return 'high';
  }
  return ratio >= MEDIUM_RATIO ? 'medium' : 'low';
}

/** 派生玩家所有城池的接壤敌情，风险高的排前面。 */
export function deriveBorderThreats(state: GameState): BorderThreat[] {
  const playerId = state.playerFactionId;
  const threats: BorderThreat[] = [];

  for (const city of Object.values(state.cities)) {
    if (city.factionId !== playerId) {
      continue;
    }
    const ownTroops = defendersAt(state, city.id, city.factionId);
    for (const enemyCityId of [...city.adjacent].sort()) {
      const enemyCity = state.cities[enemyCityId];
      if (enemyCity === undefined || enemyCity.factionId === city.factionId) {
        continue;
      }
      const intel = intelLevel(state, playerId, enemyCity.factionId);
      const enemyStock = defendersAt(state, enemyCity.id, enemyCity.factionId);
      const ratio = ownTroops > 0 ? Math.round((enemyStock / ownTroops) * 10) / 10 : null;
      threats.push({
        cityId: city.id,
        cityName: city.name,
        enemyCityId: enemyCity.id,
        enemyCityName: enemyCity.name,
        enemyFactionId: enemyCity.factionId,
        enemyFactionName: state.factions[enemyCity.factionId]?.name ?? enemyCity.factionId,
        intelLevel: intel,
        enemyTroops: intel >= 2 ? enemyStock : null,
        ownTroops,
        ratio,
        risk: riskOf(intel, ownTroops, enemyStock)
      });
    }
  }

  return threats.sort(
    (a, b) =>
      RISK_WEIGHT[b.risk] - RISK_WEIGHT[a.risk] ||
      (b.ratio ?? 0) - (a.ratio ?? 0) ||
      a.cityId.localeCompare(b.cityId) ||
      a.enemyCityId.localeCompare(b.enemyCityId)
  );
}

/** 每座己方城取风险最高的一条，供结束回合检查清单使用。 */
export function worstThreatByCity(threats: readonly BorderThreat[]): Map<string, BorderThreat> {
  const worst = new Map<string, BorderThreat>();
  for (const threat of threats) {
    const current = worst.get(threat.cityId);
    if (
      current === undefined ||
      RISK_WEIGHT[threat.risk] > RISK_WEIGHT[current.risk] ||
      (RISK_WEIGHT[threat.risk] === RISK_WEIGHT[current.risk] &&
        (threat.ratio ?? 0) > (current.ratio ?? 0))
    ) {
      worst.set(threat.cityId, threat);
    }
  }
  return worst;
}
