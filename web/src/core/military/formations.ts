import {
  cityGarrisonMix,
  cityGarrisonQuality,
  proportionalMix,
  proportionalQuality,
  troopTotal
} from '../battle';
import { appendLog } from '../log';
import type {
  Army,
  CommandResult,
  GameState,
  Officer,
  TroopMix
} from '../types';
import {
  MAX_DEPUTIES,
  INITIAL_ARMY_MORALE,
  subtractMix,
  subtractQuality,
  normalizeMix,
  normalizeQuality,
  MilitaryFailure,
  CreatePlan,
  fail,
  armyIdFor,
  isOfficerAvailable
} from './internal';

export function planCreateArmy(
  state: GameState,
  actorFactionId: string,
  request: {
    cityId: string;
    leaderId: string;
    deputyIds?: string[];
    troops: TroopMix;
    food: number;
  }
): CreatePlan | MilitaryFailure {
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (Object.values(state.armies).some((army) => army.fromCityId === city.id)) {
    return fail('E_PREREQUISITE', `${city.name}已有军团，需先解散或等其返回`);
  }

  const leader = state.officers[request.leaderId];
  if (leader === undefined) {
    return fail('E_INVALID_TARGET', `主将不存在：${request.leaderId}`);
  }
  if (leader.factionId !== actorFactionId || !leader.alive) {
    return fail('E_INVALID_TARGET', `${leader.name}无法担任主将`);
  }
  if (leader.cityId !== city.id) {
    return fail('E_INVALID_TARGET', `${leader.name}不在${city.name}`);
  }
  if (
    Object.values(state.armies).some(
      (army) => army.leaderId === leader.id || army.deputyIds.includes(leader.id)
    )
  ) {
    return fail('E_PREREQUISITE', `${leader.name}已在其他军团任职`);
  }

  const deputyIds = request.deputyIds ?? [];
  if (deputyIds.length > MAX_DEPUTIES) {
    return fail('E_PREREQUISITE', `副将最多 ${MAX_DEPUTIES} 名`);
  }
  if (new Set(deputyIds).size !== deputyIds.length) {
    return fail('E_INVALID_TARGET', '副将不能重复');
  }
  const deputies: Officer[] = [];
  for (const deputyId of deputyIds) {
    if (deputyId === leader.id) {
      return fail('E_INVALID_TARGET', '主将不能同时担任副将');
    }
    const deputy = state.officers[deputyId];
    if (deputy === undefined || !isOfficerAvailable(state, deputy, city.id, actorFactionId)) {
      return fail('E_INVALID_TARGET', `副将不可用：${deputyId}`);
    }
    deputies.push(deputy);
  }

  const troopValues = [
    request.troops.infantry,
    request.troops.cavalry,
    request.troops.archer,
    request.troops.navy
  ];
  if (troopValues.some((value) => !Number.isInteger(value) || value < 0)) {
    return fail('E_INVALID_TARGET', '兵力必须是非负整数');
  }
  const total = troopTotal(request.troops);
  if (total <= 0) {
    return fail('E_ARMY_EMPTY', '兵力不能为 0');
  }

  const cap = leader.stats.lead * 100;
  if (total > cap) {
    return fail('E_PREREQUISITE', `${leader.name}统率上限 ${cap}，当前兵力 ${total}`);
  }
  if (total > city.garrison) {
    return fail('E_NO_RESOURCE', `驻军不足：需要 ${total}，${city.name}当前 ${city.garrison}`);
  }
  if (!Number.isInteger(request.food) || request.food <= 0) {
    return fail('E_NO_RESOURCE', '携带粮草必须大于 0');
  }
  if (request.food > city.food) {
    return fail('E_NO_RESOURCE', `粮草不足：需要 ${request.food}，${city.name}当前 ${city.food}`);
  }

  return { ok: true, city, leader, deputies, total };
}

export function createArmy(
  state: GameState,
  actorFactionId: string,
  request: {
    cityId: string;
    leaderId: string;
    deputyIds?: string[];
    troops: TroopMix;
    food: number;
  }
): CommandResult {
  const plan = planCreateArmy(state, actorFactionId, request);
  if (!plan.ok) {
    return plan;
  }

  const { city, leader, deputies, total } = plan;
  const cityMix = cityGarrisonMix(city);
  const cityQuality = cityGarrisonQuality(city);
  const armyTroops = normalizeMix(request.troops, total);
  const armyQuality = proportionalQuality(cityQuality, total, city.garrison);
  const takenMix = proportionalMix(cityMix, total, city.garrison);
  const remainingMix = normalizeMix(subtractMix(cityMix, takenMix), city.garrison - total);
  const remainingQuality = subtractQuality(cityQuality, armyQuality);
  const army: Army = {
    id: armyIdFor(state, city.id),
    factionId: actorFactionId,
    leaderId: leader.id,
    deputyIds: deputies.map((deputy) => deputy.id),
    troops: armyTroops,
    quality: armyQuality,
    food: request.food,
    morale: INITIAL_ARMY_MORALE,
    training: city.training,
    fromCityId: city.id,
    toCityId: null,
    daysLeft: 0,
    stance: 'defend',
    route: [],
    formation: 'fish_scale',
    tactics: [],
    duel: false,
    siegeOnFailure: false
  };

  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: {
          ...city,
          garrison: city.garrison - total,
          garrisonMix: remainingMix,
          garrisonQuality: normalizeQuality(remainingQuality, city.garrison - total),
          food: city.food - request.food
        }
      },
      armies: { ...state.armies, [army.id]: army },
      log: appendLog(
        state,
        `${city.name}：${leader.name}编成军团，兵力 ${total}，粮 ${request.food}`
      )
    },
    events: []
  };
}

/** 出征校验；march 与 can 共用。 */
