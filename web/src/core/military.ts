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
import { resolveBattle, scaleTroops, troopTotal } from './battle';
import { troopFoodCost } from './economy';
import { appendLog } from './log';
import type {
  Army,
  BattleReport,
  City,
  CommandResult,
  ErrorCode,
  GameState,
  Officer,
  TroopMix
} from './types';

export { scaleTroops, troopTotal };

const MAX_DEPUTIES = 2;
const INITIAL_ARMY_MORALE = 80;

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
  const army: Army = {
    id: armyIdFor(state, city.id),
    factionId: actorFactionId,
    leaderId: leader.id,
    deputyIds: deputies.map((deputy) => deputy.id),
    troops: { ...request.troops },
    food: request.food,
    morale: INITIAL_ARMY_MORALE,
    training: city.training,
    fromCityId: city.id,
    toCityId: null,
    daysLeft: 0,
    stance: 'defend'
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
  if (target.factionId === army.factionId) {
    return fail('E_INVALID_TARGET', `不能出征己方城池：${target.name}`);
  }
  const origin = state.cities[army.fromCityId];
  if (origin === undefined) {
    return fail('E_INVALID_TARGET', `军团出发城池不存在：${army.fromCityId}`);
  }
  if (!origin.adjacent.includes(target.id)) {
    return fail('E_CITY_NOT_ADJACENT', `${target.name}与${origin.name}不相邻`);
  }
  if (troopTotal(army.troops) <= 0) {
    return fail('E_ARMY_EMPTY', '军团没有可战之兵');
  }
  if (army.food <= 0) {
    return fail('E_NO_RESOURCE', '粮草耗尽，无法出征');
  }
  return { ok: true, army, target };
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

  const { army, target } = plan;
  const origin = state.cities[army.fromCityId];
  const leader = state.officers[army.leaderId];
  return {
    ok: true,
    state: {
      ...state,
      armies: {
        ...state.armies,
        [army.id]: {
          ...army,
          toCityId: target.id,
          daysLeft: 1,
          stance: 'march'
        }
      },
      log: appendLog(
        state,
        `${leader?.name ?? army.leaderId}自${origin?.name ?? army.fromCityId}出征${target.name}`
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

export function disband(
  state: GameState,
  actorFactionId: string,
  armyId: string
): CommandResult {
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

function withoutArmy(armies: Record<string, Army>, armyId: string): Record<string, Army> {
  const next = { ...armies };
  delete next[armyId];
  return next;
}

function clampStat(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** 攻方获胜：城池易主、主将就任太守、残军转为守军。 */
function applyCapture(state: GameState, army: Army, target: City, report: BattleReport): GameState {
  const attackerName = state.factions[army.factionId]?.name ?? army.factionId;
  const captured: City = {
    ...target,
    factionId: army.factionId,
    governorId: army.leaderId,
    garrison: report.attackerSurvivors,
    training: army.training,
    morale: clampStat(target.morale - 20),
    order: clampStat(target.order - 30),
    siege: 0,
    food: target.food + army.food
  };

  const cities = { ...state.cities, [captured.id]: captured };
  const origin = cities[army.fromCityId];
  if (origin !== undefined && origin.governorId === army.leaderId) {
    cities[origin.id] = { ...origin, governorId: null };
  }

  const officers = { ...state.officers };
  for (const officerId of [army.leaderId, ...army.deputyIds]) {
    const officer = officers[officerId];
    if (officer !== undefined) {
      officers[officerId] = { ...officer, cityId: captured.id };
    }
  }

  return {
    ...state,
    cities,
    officers,
    armies: withoutArmy(state.armies, army.id),
    log: appendLog(
      state,
      `${captured.name}易主：${report.defenderFactionName} → ${attackerName}，${report.attackerSurvivors} 人驻守`
    )
  };
}

/** 守方获胜：城池保留残余守军，攻方残军回到出发城池。 */
function applyDefense(state: GameState, army: Army, target: City, report: BattleReport): GameState {
  const cities = {
    ...state.cities,
    [target.id]: { ...target, garrison: report.defenderSurvivors, siege: 0 }
  };

  let armies = state.armies;
  if (report.attackerSurvivors > 0) {
    armies = {
      ...armies,
      [army.id]: {
        ...army,
        troops: scaleTroops(army.troops, report.attackerSurvivors),
        toCityId: null,
        daysLeft: 0,
        stance: 'defend'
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

/** 目标已被友军先行占领：残军并入城池，避免同势力内战。 */
function mergeIntoFriendlyCity(state: GameState, army: Army, target: City): GameState {
  const total = troopTotal(army.troops);
  return {
    ...state,
    cities: {
      ...state.cities,
      [target.id]: {
        ...target,
        garrison: target.garrison + total,
        food: target.food + army.food
      }
    },
    armies: withoutArmy(state.armies, army.id),
    log: appendLog(state, `${target.name}已属友军，${army.leaderId}所部并入守军`)
  };
}

/**
 * 月底行军结算：按 armyId 排序，逐支处理行军中的军团。
 * 先扣粮（不足则士气 -10），再战斗；返回战报与被灭势力。
 */
export function resolveMovement(state: GameState, balance: Balance): MovementResolution {
  let current = state;
  const reports: BattleReport[] = [];
  const eliminated = new Set<string>();

  for (const armyId of Object.keys(state.armies).sort()) {
    const army = current.armies[armyId];
    if (army === undefined || army.stance !== 'march' || army.toCityId === null) {
      continue;
    }
    const target = current.cities[army.toCityId];
    const leader = current.officers[army.leaderId];
    if (target === undefined || leader === undefined) {
      current = { ...current, armies: withoutArmy(current.armies, armyId) };
      continue;
    }

    const total = troopTotal(army.troops);
    const foodCost = troopFoodCost(total);
    const fed = army.food >= foodCost;
    const marching: Army = {
      ...army,
      food: Math.max(0, army.food - foodCost),
      morale: fed ? army.morale : Math.max(0, army.morale - 10)
    };
    current = { ...current, armies: { ...current.armies, [armyId]: marching } };
    if (!fed) {
      current = {
        ...current,
        log: appendLog(current, `${leader.name}军粮不足，士气下降`, current.date)
      };
    }

    if (target.factionId === army.factionId) {
      current = mergeIntoFriendlyCity(current, marching, target);
      continue;
    }

    const defenderLeader =
      target.governorId === null ? null : (current.officers[target.governorId] ?? null);
    const outcome = resolveBattle({
      balance,
      rng: current.rng,
      date: current.date,
      army: marching,
      city: target,
      attackerLeader: leader,
      defenderLeader,
      attackerFactionName: current.factions[army.factionId]?.name ?? army.factionId,
      defenderFactionName: current.factions[target.factionId]?.name ?? target.factionId
    });
    reports.push(outcome.report);
    current = {
      ...current,
      rng: outcome.rng,
      log: appendLog(
        current,
        `${leader.name}进攻${target.name}：${outcome.report.winner === 'attacker' ? '攻方胜' : '守方胜'}`,
        current.date
      )
    };

    if (outcome.report.winner === 'attacker') {
      const oldFactionId = target.factionId;
      current = applyCapture(current, marching, target, outcome.report);
      const stillAlive = Object.values(current.cities).some(
        (city) => city.factionId === oldFactionId
      );
      if (!stillAlive) {
        eliminated.add(oldFactionId);
        current = {
          ...current,
          log: appendLog(
            current,
            `${current.factions[oldFactionId]?.name ?? oldFactionId}已被灭国`,
            current.date
          )
        };
      }
    } else {
      current = applyDefense(current, marching, target, outcome.report);
    }
  }

  return { state: current, reports, eliminatedFactionIds: [...eliminated] };
}
