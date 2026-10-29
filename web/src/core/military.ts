/**
 * 军团与行军（P1-09，02-module-spec §2.10）。
 *
 * P1 范围：
 * - 每城最多 1 支军团，统率上限 = 主将统率 × 100；
 * - 出征只能打相邻敌城，每月移动 1 跳；
 * - 月底行军 → 单场战斗 → 城池易主/残军返回；
 * - 阵法/战法/兵种相克/俘获/围城留到 P2。
 *
 * battle 保持纯函数；本模块负责把战报结果落盘为新的 GameState。
 */
import type { Balance } from '../data/schemas';
import {
  battlePowers,
  captureChanceOf,
  cityGarrisonMix,
  cityGarrisonQuality,
  proportionalMix,
  proportionalQuality,
  resolveBattle,
  scaleQuality,
  scaleTroops,
  troopTotal,
  type BattleContext
} from './battle';
import { troopFoodCost } from './economy';
import { appendLog } from './log';
import { takeCaptive } from './personnelCommands';
import type {
  Army,
  BattleReport,
  City,
  CommandResult,
  ErrorCode,
  GameState,
  Officer,
  QualityMix,
  TroopMix
} from './types';

export { scaleTroops, troopTotal };

const MAX_DEPUTIES = 2;
const INITIAL_ARMY_MORALE = 80;

function addMix(a: TroopMix, b: TroopMix): TroopMix {
  return {
    infantry: a.infantry + b.infantry,
    cavalry: a.cavalry + b.cavalry,
    archer: a.archer + b.archer,
    navy: a.navy + b.navy
  };
}

function addQuality(a: QualityMix, b: QualityMix): QualityMix {
  return {
    rookie: a.rookie + b.rookie,
    veteran: a.veteran + b.veteran,
    elite: a.elite + b.elite
  };
}

function subtractMix(a: TroopMix, b: TroopMix): TroopMix {
  return {
    infantry: Math.max(0, a.infantry - b.infantry),
    cavalry: Math.max(0, a.cavalry - b.cavalry),
    archer: Math.max(0, a.archer - b.archer),
    navy: Math.max(0, a.navy - b.navy)
  };
}

function subtractQuality(a: QualityMix, b: QualityMix): QualityMix {
  return {
    rookie: Math.max(0, a.rookie - b.rookie),
    veteran: Math.max(0, a.veteran - b.veteran),
    elite: Math.max(0, a.elite - b.elite)
  };
}

function normalizeMix(mix: TroopMix, total: number): TroopMix {
  const next = { ...mix };
  const diff = total - troopTotal(next);
  if (diff >= 0) {
    next.infantry += diff;
    return next;
  }
  let remove = -diff;
  for (const key of ['infantry', 'cavalry', 'archer', 'navy'] as const) {
    const cut = Math.min(next[key], remove);
    next[key] -= cut;
    remove -= cut;
    if (remove === 0) {
      break;
    }
  }
  return next;
}

function normalizeQuality(quality: QualityMix, total: number): QualityMix {
  const next = { ...quality };
  const diff = total - (next.rookie + next.veteran + next.elite);
  if (diff >= 0) {
    next.veteran += diff;
    return next;
  }
  let remove = -diff;
  for (const key of ['rookie', 'veteran', 'elite'] as const) {
    const cut = Math.min(next[key], remove);
    next[key] -= cut;
    remove -= cut;
    if (remove === 0) {
      break;
    }
  }
  return next;
}

type MilitaryFailure = { ok: false; code: ErrorCode; message: string };

interface CreatePlan {
  ok: true;
  city: City;
  leader: Officer;
  deputies: Officer[];
  total: number;
}

interface MarchPlan {
  ok: true;
  army: Army;
  target: City;
  route: MarchRoute;
}

/** 行军路线（P2-03）：含出发城与目标城，ETA 以跳数计。 */
export interface MarchRoute {
  path: string[];
  etaMonths: number;
}

/** 取军团路线；旧档没有 route 时按出发城→目标城兜底。 */
export function routeOf(army: Army): string[] {
  if (army.route !== undefined && army.route.length > 0) {
    return army.route;
  }
  if (army.toCityId !== null) {
    return [army.fromCityId, army.toCityId];
  }
  return [];
}

/** 军团当前所在城：驻防取出发城，行军按剩余跳数推导已走到的城。 */
export function currentCityOf(army: Army): string {
  if (army.stance === 'siege' && army.toCityId !== null) {
    return army.toCityId;
  }
  if (army.stance !== 'march' || army.toCityId === null) {
    return army.fromCityId;
  }
  const route = routeOf(army);
  if (route.length < 2) {
    return army.fromCityId;
  }
  const index = Math.min(route.length - 1, Math.max(0, route.length - 1 - army.daysLeft));
  return route[index] ?? army.fromCityId;
}

/**
 * BFS 求安全路线：中间城必须归本势力，目标城可敌可友。
 * 邻接按字典序展开，保证同跳数路线可复现。
 */
export function findMarchRoute(
  state: GameState,
  army: Army,
  targetCityId: string
): MarchRoute | null {
  if (targetCityId === army.fromCityId || state.cities[army.fromCityId] === undefined) {
    return null;
  }
  if (state.cities[targetCityId] === undefined) {
    return null;
  }

  const queue: string[][] = [[army.fromCityId]];
  const visited = new Set<string>([army.fromCityId]);
  while (queue.length > 0) {
    const path = queue.shift();
    if (path === undefined) {
      break;
    }
    const last = path[path.length - 1];
    if (last === targetCityId) {
      return { path, etaMonths: path.length - 1 };
    }
    const city = state.cities[last];
    if (city === undefined) {
      continue;
    }
    for (const nextId of [...city.adjacent].sort()) {
      if (visited.has(nextId)) {
        continue;
      }
      const next = state.cities[nextId];
      if (next === undefined) {
        continue;
      }
      if (next.factionId !== army.factionId && nextId !== targetCityId) {
        continue;
      }
      visited.add(nextId);
      queue.push([...path, nextId]);
    }
  }
  return null;
}

function fail(code: ErrorCode, message: string): MilitaryFailure {
  return { ok: false, code, message };
}

function armyIdFor(state: GameState, cityId: string): string {
  return `army-${state.date.year}-${state.date.month}-${cityId}`;
}

function isOfficerAvailable(
  state: GameState,
  officer: Officer,
  cityId: string,
  factionId: string
): boolean {
  return (
    officer.alive &&
    officer.factionId === factionId &&
    officer.cityId === cityId &&
    !Object.values(state.armies).some(
      (army) => army.leaderId === officer.id || army.deputyIds.includes(officer.id)
    )
  );
}

/** 编成校验；createArmy 与 can 共用，保证按钮禁用原因与执行结果一致。 */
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

export interface MovementResolution {
  state: GameState;
  reports: BattleReport[];
  eliminatedFactionIds: string[];
}

/** 解散校验：只能解散驻守中的己方军团，兵力与粮草会退回出发城池。 */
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

export interface BattleEstimate {
  attackerPower: number;
  defenderPower: number;
  attackerMin: number;
  attackerMax: number;
  winChance: number;
  captureChance: number;
  formation: string;
  tactics: string[];
  duel: boolean;
  siegeLevel: number;
}

/** 战力预估：与 resolveBattle 共用 battlePowers，roll=0/0.5/1 给出区间。 */
export function estimateBattle(
  state: GameState,
  armyId: string,
  targetCityId: string,
  balance: Balance
): BattleEstimate | null {
  const army = state.armies[armyId];
  const city = state.cities[targetCityId];
  const leader = army === undefined ? undefined : state.officers[army.leaderId];
  if (army === undefined || city === undefined || leader === undefined) {
    return null;
  }
  const defenderLeader =
    city.governorId === null ? null : (state.officers[city.governorId] ?? null);
  const context: BattleContext = {
    balance,
    rng: state.rng,
    date: state.date,
    army,
    city,
    attackerLeader: leader,
    defenderLeader,
    attackerFactionName: state.factions[army.factionId]?.name ?? army.factionId,
    defenderFactionName: state.factions[city.factionId]?.name ?? city.factionId
  };
  const mid = battlePowers(context, 0.5);
  const min = battlePowers(context, 0);
  const max = battlePowers(context, 1);
  const captureChance = captureChanceOf(
    mid.attackerPower,
    mid.defenderPower,
    city.morale,
    city,
    balance
  );
  return {
    attackerPower: mid.attackerPower,
    defenderPower: mid.defenderPower,
    attackerMin: min.attackerPower,
    attackerMax: max.attackerPower,
    winChance: Math.min(
      0.95,
      Math.max(0.05, 0.5 + (mid.attackerPower / Math.max(1, mid.defenderPower) - 1) * 0.35)
    ),
    captureChance,
    formation: army.formation ?? 'fish_scale',
    tactics: [...(army.tactics ?? [])],
    duel: army.duel === true,
    siegeLevel: city.siege
  };
}

// ---------- 出征目标与路线预览（P3-03） ----------

/** 地图目标模式所需信息：可达者带路线与 ETA，不可达者带首条阻塞原因。 */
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

function withoutArmy(armies: Record<string, Army>, armyId: string): Record<string, Army> {
  const next = { ...armies };
  delete next[armyId];
  return next;
}

function clampStat(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * 军团迁移：把主将/副将迁入目标城，并清空他们在其他城的太守位。
 * exceptCityId 用于驻防：目标城若本就把该武将列为太守，应保留。
 */
function moveArmyOfficers(
  state: GameState,
  army: Army,
  cityId: string,
  exceptCityId?: string
): { cities: GameState['cities']; officers: GameState['officers'] } {
  const movingIds = new Set([army.leaderId, ...army.deputyIds]);
  const cities = { ...state.cities };
  for (const [id, city] of Object.entries(cities)) {
    if (id === exceptCityId) {
      continue;
    }
    if (city.governorId !== null && movingIds.has(city.governorId)) {
      cities[id] = { ...city, governorId: null };
    }
  }

  const officers = { ...state.officers };
  for (const officerId of movingIds) {
    const officer = officers[officerId];
    if (officer !== undefined) {
      officers[officerId] = { ...officer, cityId };
    }
  }
  return { cities, officers };
}

/** 攻方获胜：城池易主、主将就任太守、残军转为守军。 */
function applyCapture(state: GameState, army: Army, target: City, report: BattleReport): GameState {
  const attackerName = state.factions[army.factionId]?.name ?? army.factionId;
  const captured: City = {
    ...target,
    factionId: army.factionId,
    governorId: army.leaderId,
    garrison: report.attackerSurvivors,
    garrisonMix: scaleTroops(army.troops, report.attackerSurvivors),
    garrisonQuality: scaleQuality(
      army.quality ?? { rookie: 0, veteran: troopTotal(army.troops), elite: 0 },
      report.attackerSurvivors
    ),
    training: army.training,
    morale: clampStat(target.morale - 20),
    order: clampStat(target.order - 30),
    siege: 0,
    food: target.food + army.food
  };

  const moved = moveArmyOfficers(state, army, captured.id);
  const cities = { ...moved.cities, [captured.id]: captured };
  const officers = moved.officers;

  // 一人一职：主将就任太守时卸任中央官职，否则会违反“官职/太守互斥”不变式。
  const careers = { ...state.personnel.officers };
  const factions = { ...state.factions };

  // P4-10 QA-04（方案 B）：城破时未被俘的守方武将就地转为在野，留在本城，可被胜方招降。
  // - 君主不转：assertValid 要求 faction.rulerId 属本势力，转走会破坏不变式。
  // - 军团任职者不转：主帅/副将若变成在野，会出现“军团主将不属于该势力”。
  // - 储君若一并失所，清空储位（`heirId: null`），避免“储君在敌城却仍属本势力”。
  // - 中央官职一并卸任：在野武将不能持有官职。
  const takenCaptive = new Set(report.capturedOfficerIds);
  const servingInArmy = new Set<string>();
  for (const army of Object.values(state.armies)) {
    servingInArmy.add(army.leaderId);
    for (const deputyId of army.deputyIds) {
      servingInArmy.add(deputyId);
    }
  }
  const stranded: string[] = [];
  for (const officer of Object.values(state.officers)) {
    if (!officer.alive || officer.factionId === null) {
      continue;
    }
    if (officer.cityId !== target.id || officer.factionId !== target.factionId) {
      continue;
    }
    if (takenCaptive.has(officer.id) || servingInArmy.has(officer.id)) {
      continue;
    }
    const faction = state.factions[officer.factionId];
    if (faction?.rulerId === officer.id) {
      continue;
    }

    officers[officer.id] = { ...officer, factionId: null };
    const career = careers[officer.id];
    if (career !== undefined && career.officeId !== null) {
      careers[officer.id] = { ...career, officeId: null };
    }
    if (faction !== undefined && faction.heirId === officer.id) {
      factions[faction.id] = { ...faction, heirId: null };
    }
    stranded.push(officer.name);
  }

  const leaderCareer = careers[army.leaderId];
  let log = appendLog(
    state,
    `${captured.name}易主：${report.defenderFactionName} → ${attackerName}，${report.attackerSurvivors} 人驻守`
  );
  if (stranded.length > 0) {
    log = appendLog(
      { ...state, log },
      `${stranded.join('、')}失去所部，流落${captured.name}`,
      state.date
    );
  }
  if (leaderCareer !== undefined && leaderCareer.officeId !== null) {
    careers[army.leaderId] = { ...leaderCareer, officeId: null };
    log = appendLog(
      { ...state, log },
      `${officers[army.leaderId]?.name ?? army.leaderId}卸任中央官职，就任${captured.name}太守`
    );
  }

  return {
    ...state,
    factions,
    cities,
    officers,
    personnel: { ...state.personnel, officers: careers },
    armies: withoutArmy(state.armies, army.id),
    log
  };
}

/** 守方获胜：城池保留残余守军，攻方残军回到出发城池。 */
function applyDefense(state: GameState, army: Army, target: City, report: BattleReport): GameState {
  const cities = {
    ...state.cities,
    [target.id]: {
      ...target,
      garrison: report.defenderSurvivors,
      garrisonMix: scaleTroops(cityGarrisonMix(target), report.defenderSurvivors),
      garrisonQuality: scaleQuality(cityGarrisonQuality(target), report.defenderSurvivors),
      siege: 0
    }
  };
  const origin = state.cities[army.fromCityId];
  if (origin === undefined || origin.factionId !== army.factionId) {
    return {
      ...state,
      cities,
      armies: withoutArmy(state.armies, army.id),
      log: appendLog(
        state,
        `${state.officers[army.leaderId]?.name ?? army.leaderId}进攻${target.name}失败且退路已断，所部溃散`
      )
    };
  }

  let armies = state.armies;
  if (report.attackerSurvivors > 0) {
    armies = {
      ...armies,
      [army.id]: {
        ...army,
        troops: scaleTroops(army.troops, report.attackerSurvivors),
        quality: scaleQuality(
          army.quality ?? { rookie: 0, veteran: troopTotal(army.troops), elite: 0 },
          report.attackerSurvivors
        ),
        toCityId: null,
        daysLeft: 0,
        stance: 'defend',
        route: []
      }
    };
  } else {
    armies = withoutArmy(armies, army.id);
  }

  return {
    ...state,
    cities,
    armies,
    log: appendLog(state, `${army.leaderId}进攻${target.name}失败，攻方退回`)
  };
}

/** 补给线：出发城与已走过路段均归本势力；驻防军团看所在城。 */
export function supplyOpenOf(state: GameState, army: Army): boolean {
  const origin = state.cities[army.fromCityId];
  if (origin === undefined || origin.factionId !== army.factionId) {
    return false;
  }
  if (army.stance !== 'march' && army.stance !== 'siege') {
    return true;
  }
  if (army.toCityId === null) {
    return false;
  }

  const route = routeOf(army);
  if (route.length < 2) {
    return false;
  }
  const index =
    army.stance === 'siege'
      ? route.length - 2
      : Math.min(route.length - 1, Math.max(0, route.length - 1 - army.daysLeft));
  const finalCity = state.cities[route[route.length - 1]];
  const lastSupplyIndex =
    finalCity !== undefined && finalCity.factionId === army.factionId
      ? route.length - 1
      : route.length - 2;
  const end = Math.min(index, lastSupplyIndex);
  for (let i = 0; i <= end; i += 1) {
    const city = state.cities[route[i]];
    if (city === undefined || city.factionId !== army.factionId) {
      return false;
    }
  }
  return true;
}

/** 补给线开启时，从出发城补到“月耗 × supplyReserveMonths”，损耗按已走跳数累计。 */
function refillFromOrigin(state: GameState, army: Army, balance: Balance): GameState {
  const origin = state.cities[army.fromCityId];
  if (origin === undefined || origin.factionId !== army.factionId) {
    return state;
  }
  const cost = troopFoodCost(troopTotal(army.troops));
  const reserve = Math.floor(cost * balance.logistics.supplyReserveMonths);
  if (reserve <= army.food) {
    return state;
  }

  const route = routeOf(army);
  const hops = Math.max(0, route.length - 1 - army.daysLeft);
  const loss = Math.min(0.9, balance.logistics.transportLossPerHop * hops);
  const need = reserve - army.food;
  const draw = Math.min(origin.food, Math.ceil(need / (1 - loss)));
  if (draw <= 0) {
    return state;
  }
  const delivered = Math.floor(draw * (1 - loss));

  return {
    ...state,
    cities: { ...state.cities, [origin.id]: { ...origin, food: origin.food - draw } },
    armies: { ...state.armies, [army.id]: { ...army, food: army.food + delivered } }
  };
}

/** 路线中断/退路被断：能回出发城就回，否则军团溃散。 */
function retreatOrDisband(
  state: GameState,
  army: Army,
  leaderName: string,
  reason: string
): GameState {
  const origin = state.cities[army.fromCityId];
  if (origin !== undefined && origin.factionId === army.factionId) {
    return {
      ...state,
      armies: {
        ...state.armies,
        [army.id]: { ...army, stance: 'defend', toCityId: null, daysLeft: 0, route: [] }
      },
      log: appendLog(state, `${leaderName}所部${reason}，退回${origin.name}`, state.date)
    };
  }
  return {
    ...state,
    armies: withoutArmy(state.armies, army.id),
    log: appendLog(state, `${leaderName}所部${reason}且退路已断，溃散`, state.date)
  };
}

/** 抵达友城：就地驻防；若该城已有军团，则并入守军，保持一城一军。 */
function stationArmy(state: GameState, army: Army, city: City, leaderName: string): GameState {
  const moved = moveArmyOfficers(state, army, city.id, city.id);
  const targetCity = moved.cities[city.id] ?? city;
  const other = Object.values(state.armies).find(
    (item) =>
      item.id !== army.id && item.fromCityId === city.id && item.factionId === army.factionId
  );
  if (other !== undefined) {
    return {
      ...state,
      cities: {
        ...moved.cities,
        [city.id]: {
          ...targetCity,
          garrison: targetCity.garrison + troopTotal(army.troops),
          garrisonMix: addMix(cityGarrisonMix(targetCity), army.troops),
          garrisonQuality: normalizeQuality(
            addQuality(
              cityGarrisonQuality(targetCity),
              army.quality ?? { rookie: 0, veteran: troopTotal(army.troops), elite: 0 }
            ),
            targetCity.garrison + troopTotal(army.troops)
          ),
          food: targetCity.food + army.food
        }
      },
      officers: moved.officers,
      armies: withoutArmy(state.armies, army.id),
      log: appendLog(state, `${city.name}已有驻军，${leaderName}所部并入守军`, state.date)
    };
  }
  return {
    ...state,
    cities: moved.cities,
    officers: moved.officers,
    armies: {
      ...state.armies,
      [army.id]: {
        ...army,
        fromCityId: city.id,
        toCityId: null,
        daysLeft: 0,
        stance: 'defend',
        route: []
      }
    },
    log: appendLog(state, `${leaderName}所部抵达${city.name}，就地驻防`, state.date)
  };
}

/** 可俘获的守城武将：存活、属守方、在本城，排除君主/军团任职/既有俘虏。 */
function capturableDefenders(state: GameState, city: City): Officer[] {
  const rulers = new Set(Object.values(state.factions).map((faction) => faction.rulerId));
  const armyIds = new Set(
    Object.values(state.armies).flatMap((army) => [army.leaderId, ...army.deputyIds])
  );
  const captiveIds = new Set(state.personnel.captives.map((captive) => captive.officerId));
  return Object.values(state.officers)
    .filter(
      (officer) =>
        officer.alive &&
        officer.factionId === city.factionId &&
        officer.cityId === city.id &&
        !rulers.has(officer.id) &&
        !armyIds.has(officer.id) &&
        !captiveIds.has(officer.id)
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 补给/扣粮：行军与围城共用。 */
function consumeArmySupply(
  state: GameState,
  army: Army,
  leaderName: string,
  balance: Balance
): { state: GameState; army: Army } {
  let current = state;
  let moving = army;
  if (supplyOpenOf(current, moving)) {
    current = refillFromOrigin(current, moving, balance);
    moving = current.armies[army.id] ?? moving;
  } else {
    moving = {
      ...moving,
      morale: clampStat(moving.morale - balance.logistics.supplyCutMoralePenalty)
    };
    current = {
      ...current,
      armies: { ...current.armies, [army.id]: moving },
      log: appendLog(current, `${leaderName}军补给线被切断，士气下降`, current.date)
    };
  }

  const foodCost = troopFoodCost(troopTotal(moving.troops));
  if (moving.food >= foodCost) {
    moving = { ...moving, food: moving.food - foodCost };
  } else {
    moving = { ...moving, food: 0, morale: clampStat(moving.morale - 10) };
    current = {
      ...current,
      log: appendLog(current, `${leaderName}军粮不足，士气下降`, current.date)
    };
  }
  current = { ...current, armies: { ...current.armies, [army.id]: moving } };
  return { state: current, army: moving };
}

/** 抵达敌城：战斗 → 俘获/占城；战败时按军令转入围城或退回。 */
function resolveArrival(
  state: GameState,
  army: Army,
  city: City,
  leader: Officer,
  balance: Balance
): { state: GameState; report: BattleReport; eliminatedFactionId: string | null } {
  const defenderLeader =
    city.governorId === null ? null : (state.officers[city.governorId] ?? null);
  const outcome = resolveBattle({
    balance,
    rng: state.rng,
    date: state.date,
    army: { ...army, daysLeft: 0 },
    city,
    attackerLeader: leader,
    defenderLeader,
    defenderOfficers: capturableDefenders(state, city),
    attackerFactionName: state.factions[army.factionId]?.name ?? army.factionId,
    defenderFactionName: state.factions[city.factionId]?.name ?? city.factionId
  });

  const postArmy: Army = { ...army, morale: outcome.report.attackerMorale };
  const postCity: City = { ...city, morale: outcome.report.defenderMorale };
  let next: GameState = {
    ...state,
    cities: { ...state.cities, [city.id]: postCity },
    rng: outcome.rng,
    log: appendLog(
      state,
      `${leader.name}进攻${city.name}：${outcome.report.winner === 'attacker' ? '攻方胜' : '守方胜'}`,
      state.date
    )
  };

  if (outcome.report.winner === 'attacker') {
    const oldFactionId = city.factionId;
    next = applyCapture(next, postArmy, postCity, outcome.report);
    for (const officerId of outcome.report.capturedOfficerIds) {
      next = takeCaptive(next, officerId, army.factionId, city.id);
    }
    if (outcome.report.capturedOfficerIds.length > 0) {
      const names = outcome.report.capturedOfficerIds
        .map((id) => next.officers[id]?.name ?? id)
        .join('、');
      next = { ...next, log: appendLog(next, `${names}被俘`, next.date) };
    }
    return { state: next, report: outcome.report, eliminatedFactionId: oldFactionId };
  }

  const siegeLevel = Math.min(balance.combat.siegeMaxLevel, postCity.siege + 1);
  const canSiege =
    postArmy.siegeOnFailure === true &&
    outcome.report.attackerSurvivors > 0 &&
    postArmy.food > 0 &&
    postArmy.morale >= balance.combat.siegeRetreatMorale;
  if (canSiege) {
    next = {
      ...next,
      cities: {
        ...next.cities,
        [city.id]: {
          ...postCity,
          garrison: outcome.report.defenderSurvivors,
          garrisonMix: scaleTroops(cityGarrisonMix(postCity), outcome.report.defenderSurvivors),
          garrisonQuality: scaleQuality(
            cityGarrisonQuality(postCity),
            outcome.report.defenderSurvivors
          ),
          siege: siegeLevel
        }
      },
      armies: {
        ...next.armies,
        [army.id]: {
          ...postArmy,
          troops: scaleTroops(postArmy.troops, outcome.report.attackerSurvivors),
          quality: scaleQuality(
            postArmy.quality ?? {
              rookie: 0,
              veteran: troopTotal(postArmy.troops),
              elite: 0
            },
            outcome.report.attackerSurvivors
          ),
          stance: 'siege',
          toCityId: city.id,
          daysLeft: 0,
          route: routeOf(postArmy)
        }
      },
      log: appendLog(
        next,
        `${leader.name}攻${city.name}不下，就地围城（等级 ${siegeLevel}）`,
        next.date
      )
    };
    return { state: next, report: outcome.report, eliminatedFactionId: null };
  }

  next = applyDefense(next, postArmy, postCity, outcome.report);
  return { state: next, report: outcome.report, eliminatedFactionId: null };
}

function applyElimination(state: GameState, factionId: string, eliminated: Set<string>): GameState {
  const stillAlive = Object.values(state.cities).some((city) => city.factionId === factionId);
  if (stillAlive) {
    return state;
  }
  eliminated.add(factionId);
  return {
    ...state,
    log: appendLog(state, `${state.factions[factionId]?.name ?? factionId}已被灭国`, state.date)
  };
}

/**
 * 月底行军/围城结算：按 armyId 排序，逐支处理。
 * 行军：补给/扣粮 → 走一跳 → 抵达战斗/驻防；围城：补给/扣粮 → 再战或撤退。
 */
export function resolveMovement(state: GameState, balance: Balance): MovementResolution {
  let current = state;
  const reports: BattleReport[] = [];
  const eliminated = new Set<string>();

  for (const armyId of Object.keys(state.armies).sort()) {
    const army = current.armies[armyId];
    if (army === undefined || army.toCityId === null) {
      continue;
    }
    const leader = current.officers[army.leaderId];

    if (army.stance === 'siege') {
      const target = current.cities[army.toCityId];
      if (target === undefined || leader === undefined) {
        current = retreatOrDisband(current, army, leader?.name ?? army.leaderId, '围攻目标丢失');
        continue;
      }
      const consumed = consumeArmySupply(current, army, leader.name, balance);
      current = consumed.state;
      const besieging = consumed.army;
      if (target.factionId === besieging.factionId) {
        current = stationArmy(current, besieging, target, leader.name);
        continue;
      }
      if (besieging.food <= 0 && besieging.morale < balance.combat.siegeRetreatMorale) {
        current = retreatOrDisband(current, besieging, leader.name, '围城粮尽');
        continue;
      }
      const arrival = resolveArrival(current, besieging, target, leader, balance);
      current = arrival.state;
      reports.push(arrival.report);
      if (arrival.eliminatedFactionId !== null) {
        current = applyElimination(current, arrival.eliminatedFactionId, eliminated);
      }
      continue;
    }

    if (army.stance !== 'march') {
      continue;
    }

    const route = routeOf(army);
    const target = current.cities[army.toCityId];
    if (route.length < 2 || target === undefined || leader === undefined) {
      current = retreatOrDisband(current, army, leader?.name ?? army.leaderId, '路线丢失');
      continue;
    }

    const index = Math.min(route.length - 1, Math.max(0, route.length - 1 - army.daysLeft));
    const nextCityId = route[index + 1];
    const nextCity = nextCityId === undefined ? undefined : current.cities[nextCityId];
    if (nextCity === undefined) {
      current = retreatOrDisband(current, army, leader.name, '路线丢失');
      continue;
    }

    const consumed = consumeArmySupply(current, army, leader.name, balance);
    current = consumed.state;
    const moving = consumed.army;

    const remaining = Math.max(0, moving.daysLeft - 1);
    if (remaining > 0) {
      if (nextCity.factionId !== moving.factionId) {
        current = retreatOrDisband(current, moving, leader.name, '路线中断');
      } else {
        current = {
          ...current,
          armies: { ...current.armies, [armyId]: { ...moving, daysLeft: remaining } }
        };
      }
      continue;
    }

    if (nextCity.factionId === moving.factionId) {
      current = stationArmy(current, moving, nextCity, leader.name);
      continue;
    }

    const arrival = resolveArrival(current, moving, nextCity, leader, balance);
    current = arrival.state;
    reports.push(arrival.report);
    if (arrival.eliminatedFactionId !== null) {
      current = applyElimination(current, arrival.eliminatedFactionId, eliminated);
    }
  }

  return { state: current, reports, eliminatedFactionIds: [...eliminated] };
}
