import {
  troopTotal
} from '../battle';
import { troopFoodCost } from '../economy';
import type {
  GameState
} from '../types';
import type { Balance } from '../../data/schemas';
import { MilitaryFailure } from './internal';
import { planMarch } from './orders';
import { BattleEstimate, estimateBattle } from './estimate';

export interface MarchTargetOption {
  cityId: string;
  name: string;
  factionId: string;
  friendly: boolean;
  reachable: boolean;
  reason: string | null;
  etaMonths: number;
  route: string[];
}

/** 路线预览：行程、粮耗、补给与目标守备，供右侧面板直接展示。 */
export interface MarchPreview {
  armyId: string;
  targetCityId: string;
  targetName: string;
  route: string[];
  etaMonths: number;
  /** P5-03/F2：出征二次确认展示的随军兵力与粮草。 */
  troops: number;
  armyFood: number;
  foodCost: number;
  monthlyFood: number;
  foodMonths: number;
  supplyOpen: boolean;
  friendly: boolean;
  defenderGarrison: number;
  defenderDefense: number;
  defenderSiege: number;
  battle: BattleEstimate | null;
}

export interface MarchPreviewResult {
  ok: true;
  preview: MarchPreview;
}

/** 枚举全部城池作为出征目标；判定与 march 共用 planMarch，保证灰显原因与执行一致。 */
export function marchTargetOptions(
  state: GameState,
  actorFactionId: string,
  armyId: string
): MarchTargetOption[] {
  const army = state.armies[armyId];
  if (army === undefined) {
    return [];
  }
  return Object.keys(state.cities)
    .sort()
    .map((cityId) => {
      const city = state.cities[cityId];
      const friendly = city.factionId === army.factionId;
      const plan = planMarch(state, actorFactionId, { armyId, targetCityId: cityId });
      if (plan.ok) {
        return {
          cityId,
          name: city.name,
          factionId: city.factionId,
          friendly,
          reachable: true,
          reason: null,
          etaMonths: plan.route.etaMonths,
          route: [...plan.route.path]
        };
      }
      return {
        cityId,
        name: city.name,
        factionId: city.factionId,
        friendly,
        reachable: false,
        reason: plan.message,
        etaMonths: 0,
        route: []
      };
    });
}

/** 路线预览：月耗 × 行程估算粮耗；敌城复用 estimateBattle，友城只做驻防提示。 */
export function marchPreview(
  state: GameState,
  actorFactionId: string,
  armyId: string,
  targetCityId: string,
  balance: Balance
): MarchPreviewResult | MilitaryFailure {
  const plan = planMarch(state, actorFactionId, { armyId, targetCityId });
  if (!plan.ok) {
    return plan;
  }
  const monthly = troopFoodCost(troopTotal(plan.army.troops));
  const friendly = plan.target.factionId === plan.army.factionId;
  // findMarchRoute 只允许穿友城，因此出发后沿途补给默认通畅；目标城本身不计入。
  const supplyOpen = plan.route.path
    .slice(0, -1)
    .every((cityId) => state.cities[cityId]?.factionId === plan.army.factionId);
  return {
    ok: true,
    preview: {
      armyId,
      targetCityId,
      targetName: plan.target.name,
      route: [...plan.route.path],
      etaMonths: plan.route.etaMonths,
      troops: troopTotal(plan.army.troops),
      armyFood: plan.army.food,
      foodCost: monthly * plan.route.etaMonths,
      monthlyFood: monthly,
      foodMonths: monthly > 0 ? Math.floor(plan.army.food / monthly) : 0,
      supplyOpen,
      friendly,
      defenderGarrison: plan.target.garrison,
      defenderDefense: plan.target.defense,
      defenderSiege: plan.target.siege,
      battle: friendly ? null : estimateBattle(state, armyId, targetCityId, balance)
    }
  };
}
