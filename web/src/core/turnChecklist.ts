/**
 * 结束回合检查清单（P1-07，GAME_DESIGN §7.3）。
 *
 * P1 只覆盖已实现的规则：
 * - 缺粮：本月结算后库存见底且仍有缺口；
 * - 欠饷：军粮月耗超过月产，需要动用库存（俸禄结算在 P2 人事系统接入）；
 * - 未执行内政：城池本月没有指令记录；
 * - 太守空缺或不在本城。
 *
 * 缺粮与欠饷是必须处理项，始终展示；其余为可选提醒，UI 可勾选“本月不再提示”。
 * 预测与结算共用 economy.forecastCityMonth / garrisonFoodCost，不复制公式。
 */
import type { Balance, City } from '../data/schemas';
import { hasActedThisMonth } from './city';
import { forecastCityMonth, garrisonFoodCost, seasonOfMonth } from './economy';
import type { GameState } from './types';

export type ChecklistKind = 'foodShortage' | 'arrears' | 'unactedCity' | 'vacantGovernor';
export type ChecklistSeverity = 'critical' | 'warning';

export interface TurnChecklistItem {
  id: string;
  kind: ChecklistKind;
  severity: ChecklistSeverity;
  cityId: string;
  message: string;
}

export interface TurnChecklist {
  items: TurnChecklistItem[];
  critical: TurnChecklistItem[];
  optional: TurnChecklistItem[];
}

/** 太守必须属于本城且存活，判定口径与 city.resolveOfficer 一致。 */
function hasValidGovernor(state: GameState, city: City): boolean {
  if (city.governorId === null) {
    return false;
  }
  const governor = state.officers[city.governorId];
  return (
    governor !== undefined &&
    governor.alive &&
    governor.factionId === city.factionId &&
    governor.cityId === city.id
  );
}

export function buildTurnChecklist(state: GameState, balance: Balance): TurnChecklist {
  const season = seasonOfMonth(state.date.month);
  const items: TurnChecklistItem[] = [];

  for (const city of Object.values(state.cities)) {
    if (city.factionId !== state.playerFactionId) {
      continue;
    }

    const { foodDelta } = forecastCityMonth(city, balance, season);
    const garrisonCost = garrisonFoodCost(city);
    const projectedFood = city.food + foodDelta - garrisonCost;

    if (projectedFood < 0) {
      items.push({
        id: `foodShortage:${city.id}`,
        kind: 'foodShortage',
        severity: 'critical',
        cityId: city.id,
        message: `${city.name}：月末粮草不足，预计缺口 ${-projectedFood}`
      });
    } else if (garrisonCost > foodDelta) {
      items.push({
        id: `arrears:${city.id}`,
        kind: 'arrears',
        severity: 'critical',
        cityId: city.id,
        message: `${city.name}：军粮入不敷出，本月缺口 ${garrisonCost - foodDelta}，将动用库存`
      });
    }

    if (!hasActedThisMonth(state, city.id)) {
      items.push({
        id: `unactedCity:${city.id}`,
        kind: 'unactedCity',
        severity: 'warning',
        cityId: city.id,
        message: `${city.name}：本月尚未执行内政`
      });
    }

    if (!hasValidGovernor(state, city)) {
      items.push({
        id: `vacantGovernor:${city.id}`,
        kind: 'vacantGovernor',
        severity: 'warning',
        cityId: city.id,
        message: `${city.name}：太守空缺或不在本城`
      });
    }
  }

  return {
    items,
    critical: items.filter((item) => item.severity === 'critical'),
    optional: items.filter((item) => item.severity === 'warning')
  };
}
