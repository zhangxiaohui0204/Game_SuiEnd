/**
 * 敌军来袭预警（P5-03/F3）：纯派生，不写 GameState、不改变确定性。
 * 目标城归属与行军路线都直接读现有状态：daysLeft 来自 planMarch 用 findMarchRoute
 * 计算出的 ETA 逐月扣减，因此这里不新写寻路。
 */
import { troopTotal } from './battle';
import { routeOf } from './military';
import type { GameState } from './types';

/** 一条来袭情报；字段只够 HUD 与地图标记使用。 */
export interface Threat {
  armyId: string;
  factionName: string;
  fromCityId: string;
  toCityId: string;
  troops: number;
  /** 剩余行军跳数（= 剩余月份）。 */
  hops: number;
}

/**
 * 扫出行军目标为玩家城池的敌军军团，按剩余跳数升序（最近一条在前）。
 * 已抵达（daysLeft <= 0）与围城中的军团不算预警：它们会在结算战报里出现。
 */
export function deriveThreats(state: GameState): Threat[] {
  const threats: Threat[] = [];
  for (const armyId of Object.keys(state.armies).sort()) {
    const army = state.armies[armyId];
    if (army === undefined || army.stance !== 'march' || army.toCityId === null) {
      continue;
    }
    if (army.factionId === state.playerFactionId) {
      continue;
    }
    const target = state.cities[army.toCityId];
    if (target === undefined || target.factionId !== state.playerFactionId) {
      continue;
    }
    if (army.daysLeft <= 0) {
      continue;
    }
    // 旧档缺 route 时 routeOf 按出发城→目标城兜底；跳数仍以 daysLeft 为准。
    if (routeOf(army).length < 2) {
      continue;
    }
    threats.push({
      armyId,
      factionName: state.factions[army.factionId]?.name ?? army.factionId,
      fromCityId: army.fromCityId,
      toCityId: army.toCityId,
      troops: troopTotal(army.troops),
      hops: army.daysLeft
    });
  }
  return threats.sort((a, b) => a.hops - b.hops || a.armyId.localeCompare(b.armyId));
}
