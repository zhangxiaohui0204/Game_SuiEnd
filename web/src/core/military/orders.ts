import {
  cityGarrisonMix,
  cityGarrisonQuality,
  troopTotal
} from '../battle';
import { appendLog } from '../log';
import type {
  Army,
  City,
  CommandResult,
  GameState,
  Officer
} from '../types';
import type { Balance } from '../../data/schemas';
import {
  addMix,
  addQuality,
  normalizeQuality,
  MilitaryFailure,
  MarchPlan,
  fail,
  withoutArmy
} from './internal';
import { currentCityOf, findMarchRoute } from './route';

export function planMarch(
  state: GameState,
  actorFactionId: string,
  request: { armyId: string; targetCityId: string }
): MarchPlan | MilitaryFailure {
  const army = state.armies[request.armyId];
  if (army === undefined) {
    return fail('E_INVALID_TARGET', `军团不存在：${request.armyId}`);
  }
  if (army.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '不能指挥其他势力的军团');
  }
  if (army.stance !== 'defend') {
    return fail('E_PREREQUISITE', '军团当前无法出征');
  }
  const target = state.cities[request.targetCityId];
  if (target === undefined) {
    return fail('E_INVALID_TARGET', `目标城池不存在：${request.targetCityId}`);
  }
  if (target.id === army.fromCityId) {
    return fail('E_INVALID_TARGET', `军团已在${target.name}`);
  }
  const origin = state.cities[army.fromCityId];
  if (origin === undefined) {
    return fail('E_INVALID_TARGET', `军团出发城池不存在：${army.fromCityId}`);
  }
  if (
    target.factionId === army.factionId &&
    Object.values(state.armies).some((item) => item.id !== army.id && item.fromCityId === target.id)
  ) {
    return fail('E_PREREQUISITE', `${target.name}已有军团驻防`);
  }
  if (troopTotal(army.troops) <= 0) {
    return fail('E_ARMY_EMPTY', '军团没有可战之兵');
  }
  if (army.food <= 0) {
    return fail('E_NO_RESOURCE', '粮草耗尽，无法出征');
  }
  const route = findMarchRoute(state, army, target.id);
  if (route === null) {
    return fail('E_CITY_NOT_ADJACENT', `${target.name}没有可通行的友军路线`);
  }
  return { ok: true, army, target, route };
}

export function march(
  state: GameState,
  actorFactionId: string,
  request: { armyId: string; targetCityId: string }
): CommandResult {
  const plan = planMarch(state, actorFactionId, request);
  if (!plan.ok) {
    return plan;
  }

  const { army, target, route } = plan;
  const origin = state.cities[army.fromCityId];
  const leader = state.officers[army.leaderId];
  const friendly = target.factionId === army.factionId;
  return {
    ok: true,
    state: {
      ...state,
      armies: {
        ...state.armies,
        [army.id]: {
          ...army,
          toCityId: target.id,
          daysLeft: route.etaMonths,
          stance: 'march',
          route: route.path
        }
      },
      log: appendLog(
        state,
        `${leader?.name ?? army.leaderId}自${origin?.name ?? army.fromCityId}${
          friendly ? '开赴' : '出征'
        }${target.name}（${route.etaMonths} 个月）`
      )
    },
    events: []
  };
}

export function planDisband(
  state: GameState,
  actorFactionId: string,
  armyId: string
): { ok: true; army: Army } | MilitaryFailure {
  const army = state.armies[armyId];
  if (army === undefined) {
    return fail('E_INVALID_TARGET', `军团不存在：${armyId}`);
  }
  if (army.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '不能解散其他势力的军团');
  }
  if (army.stance !== 'defend') {
    return fail('E_PREREQUISITE', '行军中或交战中的军团无法解散');
  }
  return { ok: true, army };
}

export function disband(state: GameState, actorFactionId: string, armyId: string): CommandResult {
  const plan = planDisband(state, actorFactionId, armyId);
  if (!plan.ok) {
    return plan;
  }

  const { army } = plan;
  const city = state.cities[army.fromCityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `军团出发城池不存在：${army.fromCityId}`);
  }
  const total = troopTotal(army.troops);
  const leader = state.officers[army.leaderId];

  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: {
          ...city,
          garrison: city.garrison + total,
          garrisonMix: addMix(cityGarrisonMix(city), army.troops),
          garrisonQuality: normalizeQuality(
            addQuality(
              cityGarrisonQuality(city),
              army.quality ?? { rookie: 0, veteran: total, elite: 0 }
            ),
            city.garrison + total
          ),
          food: city.food + army.food
        }
      },
      armies: withoutArmy(state.armies, army.id),
      log: appendLog(
        state,
        `${city.name}：${leader?.name ?? army.leaderId}军团解散，${total} 人与 ${army.food} 粮归城`
      )
    },
    events: []
  };
}

// ---------- 撤回与运粮（P2-03） ----------

/** 撤回国：行军中的军团可立即回到出发城，出发城必须仍属本势力。 */
export function planRetreat(
  state: GameState,
  actorFactionId: string,
  armyId: string
): { ok: true; army: Army; origin: City } | MilitaryFailure {
  const army = state.armies[armyId];
  if (army === undefined) {
    return fail('E_INVALID_TARGET', `军团不存在：${armyId}`);
  }
  if (army.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '不能指挥其他势力的军团');
  }
  if (army.stance !== 'march' && army.stance !== 'siege') {
    return fail('E_PREREQUISITE', '当前没有可撤回的行军');
  }
  const origin = state.cities[army.fromCityId];
  if (origin === undefined || origin.factionId !== actorFactionId) {
    return fail('E_PREREQUISITE', '退路已断，无法撤回');
  }
  return { ok: true, army, origin };
}

export function retreat(state: GameState, actorFactionId: string, armyId: string): CommandResult {
  const plan = planRetreat(state, actorFactionId, armyId);
  if (!plan.ok) {
    return plan;
  }
  const { army, origin } = plan;
  const leader = state.officers[army.leaderId];
  return {
    ok: true,
    state: {
      ...state,
      armies: {
        ...state.armies,
        [army.id]: { ...army, stance: 'defend', toCityId: null, daysLeft: 0, route: [] }
      },
      log: appendLog(state, `${leader?.name ?? army.leaderId}所部撤回${origin.name}`, state.date)
    },
    events: []
  };
}

interface ResupplyPlan {
  ok: true;
  army: Army;
  city: City;
  delivered: number;
  loss: number;
}

/** 运粮：来源城须为军团当前城或相邻友城；相邻运输按跳数损耗。 */
export function planResupply(
  state: GameState,
  actorFactionId: string,
  request: { armyId: string; cityId: string; food: number },
  balance: Balance
): ResupplyPlan | MilitaryFailure {
  const army = state.armies[request.armyId];
  if (army === undefined) {
    return fail('E_INVALID_TARGET', `军团不存在：${request.armyId}`);
  }
  if (army.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '不能指挥其他势力的军团');
  }
  if (!Number.isInteger(request.food) || request.food <= 0) {
    return fail('E_NO_RESOURCE', '运粮数量必须是正整数');
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (city.food < request.food) {
    return fail('E_NO_RESOURCE', `${city.name}粮草不足`);
  }

  const currentCityId = currentCityOf(army);
  const currentCity = state.cities[currentCityId];
  if (currentCity === undefined || currentCity.factionId !== actorFactionId) {
    return fail('E_PREREQUISITE', '军团当前不在本势力城池');
  }
  if (currentCityId !== city.id && !currentCity.adjacent.includes(city.id)) {
    return fail('E_PREREQUISITE', `${city.name}与军团当前位置不相邻`);
  }

  const loss = currentCityId === city.id ? 0 : balance.logistics.transportLossPerHop;
  const delivered = Math.floor(request.food * (1 - loss));
  if (delivered <= 0) {
    return fail('E_NO_RESOURCE', '运粮数量过小，全部在途中损耗');
  }
  return { ok: true, army, city, delivered, loss };
}

export function resupply(
  state: GameState,
  actorFactionId: string,
  request: { armyId: string; cityId: string; food: number },
  balance: Balance
): CommandResult {
  const plan = planResupply(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { army, city, delivered, loss } = plan;
  const leader = state.officers[army.leaderId];
  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: { ...city, food: city.food - request.food }
      },
      armies: {
        ...state.armies,
        [army.id]: { ...army, food: army.food + delivered }
      },
      log: appendLog(
        state,
        `${city.name}向${leader?.name ?? army.leaderId}军运粮 ${request.food}（损耗 ${Math.round(
          loss * 100
        )}%）`,
        state.date
      )
    },
    events: []
  };
}

// ---------- 战前指令与战力预估（P2-04） ----------

const TACTIC_TRAITS: Record<string, string[]> = {
  fire: ['谋略', '兵法', '权谋'],
  charge: ['骁勇', '天策'],
  hold: ['仁德', '雄才']
};

/** 按主将/副将的特技与弓兵适性返回已解锁战法，顺序固定为 balance 配置顺序。 */
export function availableTactics(state: GameState, army: Army, balance: Balance): string[] {
  const officers = [army.leaderId, ...army.deputyIds]
    .map((id) => state.officers[id])
    .filter((officer): officer is Officer => officer !== undefined && officer.alive);

  const unlocked = new Set<string>();
  for (const officer of officers) {
    for (const [tacticId, traits] of Object.entries(TACTIC_TRAITS)) {
      if (officer.traits.some((trait) => traits.includes(trait))) {
        unlocked.add(tacticId);
      }
    }
    if (officer.troopApt.archer === 'S' || officer.troopApt.archer === 'A') {
      unlocked.add('arrow_rain');
    }
  }
  return Object.keys(balance.combat.tactics).filter((id) => unlocked.has(id));
}

interface OrdersPlan {
  ok: true;
  army: Army;
}

/** 战前军令校验：阵法存在、战法已解锁/不重复/不超上限。 */
export function planOrders(
  state: GameState,
  actorFactionId: string,
  request: {
    armyId: string;
    formation: string;
    tactics: string[];
    duel: boolean;
    siegeOnFailure: boolean;
  },
  balance: Balance
): OrdersPlan | MilitaryFailure {
  const army = state.armies[request.armyId];
  if (army === undefined) {
    return fail('E_INVALID_TARGET', `军团不存在：${request.armyId}`);
  }
  if (army.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '不能指挥其他势力的军团');
  }
  if (army.stance === 'retreat') {
    return fail('E_PREREQUISITE', '撤退中的军团无法下达军令');
  }
  if (balance.combat.formations[request.formation] === undefined) {
    return fail('E_INVALID_TARGET', `未知阵法：${request.formation}`);
  }
  if (typeof request.duel !== 'boolean' || typeof request.siegeOnFailure !== 'boolean') {
    return fail('E_INVALID_TARGET', '单挑/围城开关必须是布尔值');
  }
  if (!Array.isArray(request.tactics)) {
    return fail('E_INVALID_TARGET', '战法必须是数组');
  }
  if (new Set(request.tactics).size !== request.tactics.length) {
    return fail('E_PREREQUISITE', '战法不能重复选择');
  }
  if (request.tactics.length > balance.combat.maxTactics) {
    return fail('E_PREREQUISITE', `战法最多 ${balance.combat.maxTactics} 个`);
  }
  const available = availableTactics(state, army, balance);
  for (const tactic of request.tactics) {
    if (balance.combat.tactics[tactic] === undefined) {
      return fail('E_INVALID_TARGET', `未知战法：${tactic}`);
    }
    if (!available.includes(tactic)) {
      return fail('E_PREREQUISITE', `战法未解锁：${tactic}`);
    }
  }
  return { ok: true, army };
}

export function orders(
  state: GameState,
  actorFactionId: string,
  request: {
    armyId: string;
    formation: string;
    tactics: string[];
    duel: boolean;
    siegeOnFailure: boolean;
  },
  balance: Balance
): CommandResult {
  const plan = planOrders(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { army } = plan;
  const leader = state.officers[army.leaderId];
  const formation = balance.combat.formations[request.formation];
  const tacticNames = request.tactics
    .map((id) => balance.combat.tactics[id]?.name ?? id)
    .join('、');
  return {
    ok: true,
    state: {
      ...state,
      armies: {
        ...state.armies,
        [army.id]: {
          ...army,
          formation: request.formation,
          tactics: [...request.tactics],
          duel: request.duel,
          siegeOnFailure: request.siegeOnFailure
        }
      },
      log: appendLog(
        state,
        `${leader?.name ?? army.leaderId}军令：${formation?.name ?? request.formation}${
          tacticNames === '' ? '' : `，战法 ${tacticNames}`
        }`,
        state.date
      )
    },
    events: []
  };
}
