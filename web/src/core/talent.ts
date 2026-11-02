/**
 * 访贤纳士（P5-03/F7）：在城池中寻访尚未出仕的贤才。
 *
 * 设计要点：
 * - **不动 GameState 形状**：贤才池就是 `factionId === null && cityId === null` 的武将，
 *   寻访成功后只把 `cityId` 指向搜索城（仍无势力），随后走既有 `personnel.recruit`。
 * - 与内政共用「每城每月 1 个行动位」（`city.acted.<cityId>` 月戳），预览与结算是同一套公式。
 * - 随机数只从 `state.rng` 派生（独立 fork 流），固定种子可复现。
 */
import type { Balance } from '../data/schemas';
import { actedKey, hasActedThisMonth, resolveCityOfficer } from './city';
import { appendLog } from './log';
import { monthStamp } from './personnel';
import { fork, nextFloat } from './rng';
import type { City, CommandResult, ErrorCode, GameState, Officer, Rng } from './types';

type Failure = { ok: false; code: ErrorCode; message: string };

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 贤才池：存活、无势力、未任城的武将；按 id 排序保证确定性。 */
export function talentPool(state: GameState): Officer[] {
  return Object.values(state.officers)
    .filter((officer) => officer.alive && officer.factionId === null && officer.cityId === null)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * 寻访成功率 = 基础 + 执行人智力 + 城池治安 + 民心 + 势力声望。
 * 无执行人（太守空缺）时智力项按 0 计，与内政「无官员最低效率」口径一致。
 */
export function searchTalentChance(
  state: GameState,
  actorFactionId: string,
  city: City,
  officer: Officer | null,
  balance: Balance
): number {
  const config = balance.personnel.searchTalent;
  if (config === undefined) {
    return 0;
  }
  const prestige = state.factions[actorFactionId]?.prestige ?? 0;
  const raw =
    config.baseChance +
    ((officer?.stats.intel ?? 0) / 100) * config.intelWeight +
    (city.order / 100) * config.orderWeight +
    (city.morale / 100) * config.moraleWeight +
    (prestige / 100) * config.prestigeWeight;
  return clamp(raw, config.successMin, config.successMax);
}

export interface TalentSearchPlan {
  ok: true;
  city: City;
  officer: Officer | null;
  chance: number;
  goldCost: number;
  /** 待寻访的贤才池（按 id 排序）；执行时由它随机取人，避免重复全量扫描。 */
  pool: Officer[];
}

export type TalentSearchResult = TalentSearchPlan | Failure;

/**
 * 只校验不执行（预览与 can() 共用）。
 * 校验顺序：指令配置 → 城池 → 归属 → 行动位 → 执行人 → 资源 → 贤才池。
 */
export function planSearchTalent(
  state: GameState,
  actorFactionId: string,
  request: { cityId: string; officerId?: string },
  balance: Balance
): TalentSearchResult {
  const config = balance.personnel.searchTalent;
  if (config === undefined) {
    return fail('E_PREREQUISITE', '访贤纳士未开放');
  }

  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (hasActedThisMonth(state, city.id)) {
    return fail('E_ALREADY_ACTED', `${city.name}本月已执行过指令`);
  }

  const officerResult = resolveCityOfficer(state, actorFactionId, city, request.officerId);
  if (!officerResult.ok) {
    return officerResult;
  }

  if (city.gold < config.goldCost) {
    return fail(
      'E_NO_RESOURCE',
      `金不足：访贤需要 ${config.goldCost}，${city.name}当前 ${city.gold}`
    );
  }

  const pool = talentPool(state);
  if (pool.length === 0) {
    return fail('E_PREREQUISITE', '天下贤才已尽入彀中，暂无可寻访之人');
  }

  return {
    ok: true,
    city,
    officer: officerResult.officer,
    chance: searchTalentChance(state, actorFactionId, city, officerResult.officer, balance),
    goldCost: config.goldCost,
    pool
  };
}

/**
 * 执行访贤：扣金、占用本月行动位、写日志。
 * 成功时从贤才池中随机取一名安置到搜索城（仍无势力），玩家再去人事「在野」页招募。
 */
export function searchTalent(
  state: GameState,
  actorFactionId: string,
  request: { cityId: string; officerId?: string },
  balance: Balance
): CommandResult {
  const plan = planSearchTalent(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { city, officer, chance, goldCost, pool } = plan;
  // 独立 fork 流：第一次决定成败，第二次决定寻得谁；不消耗主 rng.counter。
  const label = `personnel.searchTalent.${city.id}`;
  const forked = fork(state.rng, label);
  const [roll, afterRoll] = nextFloat(forked);
  const [pick, afterPick] = nextFloat(afterRoll);
  const rng: Rng = { ...state.rng, forks: { ...state.rng.forks, [label]: afterPick.counter } };

  const success = roll < chance;
  const candidate = success
    ? pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))]
    : null;
  const factionName = state.factions[actorFactionId]?.name ?? actorFactionId;
  const seeker = officer === null ? '' : officer.name;

  return {
    ok: true,
    state: {
      ...state,
      rng,
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - goldCost }
      },
      officers:
        candidate === null
          ? state.officers
          : { ...state.officers, [candidate.id]: { ...candidate, cityId: city.id } },
      flags: {
        ...state.flags,
        // 与内政共用同一个行动位月戳：访贤之后本月不能再执行内政指令。
        [actedKey(city.id)]: monthStamp(state.date)
      },
      log: appendLog(
        state,
        candidate === null
          ? `${factionName}在${city.name}访贤未遇`
          : `${seeker === '' ? `${factionName}` : seeker}于${city.name}访得${candidate.name}，其尚未出仕`,
        state.date
      )
    },
    events:
      candidate === null
        ? []
        : [
            {
              type: 'officer.discovered',
              officerId: candidate.id,
              cityId: city.id,
              factionId: actorFactionId
            }
          ]
  };
}
