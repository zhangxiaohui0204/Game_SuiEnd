/**
 * 城池内政指令（P1-04；GAME_DESIGN §4.2/§7.5、01-architecture §7.3）。
 *
 * 设计要点：
 * - 预览（planDevelop）与执行（develop）共用同一套校验与公式，保证“预览 = 结算”；
 * - 随机数只从 state.rng 派生：预览只读取（peek）不推进，执行成功后才写回新 counter；
 * - “每城每月 1 条”用 state.flags 的月份戳记录（`city.acted.<cityId>` = year*100+month），
 *   不新增 GameState 字段，跨月自然解锁，读档天然兼容；
 * - 所有系数来自 balance.json，本文件不写死数值。
 */
import type { Balance, City, CityStatName, Officer } from '../data/schemas';
import { cityGarrisonMix, defaultTroopMix, weightedTroopMix } from './battle';
import { forecastCityMonth, manpowerCap, seasonOfMonth } from './economy';
import { appendLog } from './log';
import { modifiersOf } from './modifiers';
import { nextFloat } from './rng';
import type {
  CommandResult,
  DevelopAction,
  ErrorCode,
  GameState,
  QualityMix,
  Rng,
  TroopMix
} from './types';

const STAT_MAX = 100;
/**
 * 受开发上限约束的属性（GAME_DESIGN §5.2 指农业/商业这类“开发度”）。
 * 城防、文化、治安、训练、民心属于建设/治理，只受 0–100 约束；
 * 文化会反过来抬高农业/商业的开发上限。
 */
const DEV_STATS: ReadonlySet<CityStatName> = new Set(['agriculture', 'commerce']);

/** 城池属性中文名：规则层日志与 UI 预览共用，避免两处维护。 */
export const CITY_STAT_LABELS: Record<CityStatName, string> = {
  agriculture: '农业',
  commerce: '商业',
  defense: '城防',
  culture: '文化',
  morale: '民心',
  order: '治安',
  training: '训练'
};

export interface DevelopRequest {
  cityId: string;
  action: DevelopAction;
  officerId?: string;
}

export interface DevelopPreview {
  action: DevelopAction;
  label: string;
  officerId: string | null;
  efficiency: number;
  cityScale: number;
  goldCost: number;
  foodCost: number;
  stat: CityStatName | null;
  statBefore: number | null;
  statAfter: number | null;
  statCap: number | null;
  delta: number;
  moraleDelta: number;
  garrisonDelta: number;
  foodGain: number;
  manpowerBefore: number;
  manpowerAfter: number;
  horseCost: number;
  recruitMix: TroopMix;
}

interface PlanFailure {
  ok: false;
  code: ErrorCode;
  message: string;
}

export type DevelopPlan =
  | { ok: true; city: City; rng: Rng; flags: Record<string, number>; preview: DevelopPreview }
  | PlanFailure;

function fail(code: ErrorCode, message: string): PlanFailure {
  return { ok: false, code, message };
}

/** 月份戳：同一个月内重复执行返回 E_ALREADY_ACTED，跨月自然失效。 */
function monthStamp(date: GameState['date']): number {
  return date.year * 100 + date.month;
}

export function actedKey(cityId: string): string {
  return `city.acted.${cityId}`;
}

/** 本月该城是否已执行过指令。 */
export function hasActedThisMonth(state: GameState, cityId: string): boolean {
  return state.flags[actedKey(cityId)] === monthStamp(state.date);
}

/** 开发上限 = 基础值 + 人口(万) × 系数 + 文化 × 系数（GAME_DESIGN §5.2）。 */
export function developmentCap(city: City, balance: Balance): number {
  const config = balance.cityAction;
  const popWan = city.population / 10000;
  return Math.floor(
    config.capBase + popWan * config.capPopFactor + city.culture * config.capCultureFactor
  );
}

/** 城池规模系数：人口越多，单次开发收益越高，但有上限。 */
export function cityScale(city: City, balance: Balance): number {
  const config = balance.cityAction;
  const perMillion = city.population / 1_000_000;
  return Math.min(config.scaleMax, config.scaleBase + perMillion * config.scalePerMillionPop);
}

/** 有效太守：存活、属本势力、且在本城；口径与结束回合检查清单一致。 */
export function validGovernorOf(state: GameState, city: City): Officer | null {
  if (city.governorId === null) {
    return null;
  }
  const governor = state.officers[city.governorId];
  if (
    governor === undefined ||
    !governor.alive ||
    governor.factionId !== city.factionId ||
    governor.cityId !== city.id
  ) {
    return null;
  }
  return governor;
}

/** 太守常驻加成：任命即改变该城内政效率，不要求执行人是太守本人（P2-02）。 */
export function governorEfficiencyBonus(state: GameState, city: City, balance: Balance): number {
  return validGovernorOf(state, city) === null ? 0 : balance.office.governor.efficiencyBonus;
}

/** 执行效率 = 基础效率 + 执行人政治 / 除数 + 太守加成 + 政策建设加成（buildSpeed）；无官员按最低效率。 */
export function developEfficiency(
  officer: Officer | null,
  balance: Balance,
  extraEfficiency = 0,
  buildSpeed = 0
): number {
  const config = balance.cityAction;
  const politics = officer?.stats.politics ?? 0;
  return config.efficiencyBase + politics / config.politicsDivisor + extraEfficiency + buildSpeed;
}

/** 解析执行人：显式指定必须可用；缺省时用太守，太守不可用则按无官员处理。 */
export function resolveCityOfficer(
  state: GameState,
  actorFactionId: string,
  city: City,
  officerId?: string
): { ok: true; officer: Officer | null } | PlanFailure {
  if (officerId !== undefined) {
    const officer = state.officers[officerId];
    if (!officer) {
      return fail('E_INVALID_TARGET', `执行人不存在：${officerId}`);
    }
    if (!officer.alive) {
      return fail('E_INVALID_TARGET', `${officer.name}已阵亡，无法执行指令`);
    }
    if (officer.factionId !== actorFactionId) {
      return fail('E_NOT_OWNER', `${officer.name}不属于当前势力`);
    }
    if (officer.cityId !== city.id) {
      return fail('E_INVALID_TARGET', `${officer.name}不在${city.name}，无法执行指令`);
    }
    return { ok: true, officer };
  }

  if (city.governorId === null) {
    return { ok: true, officer: null };
  }
  const governor = state.officers[city.governorId];
  if (
    !governor ||
    !governor.alive ||
    governor.factionId !== actorFactionId ||
    governor.cityId !== city.id
  ) {
    return { ok: true, officer: null };
  }
  return { ok: true, officer: governor };
}

/** 只读地取 n 个随机浮点数，返回推进后的 Rng；预览不落盘，执行才写回。 */
function peekFloats(rng: Rng, count: number): { values: number[]; next: Rng } {
  const values: number[] = [];
  let current = rng;
  for (let i = 0; i < count; i += 1) {
    const [value, next] = nextFloat(current);
    values.push(value);
    current = next;
  }
  return { values, next: current };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function emptyTroopMix(): TroopMix {
  return { infantry: 0, cavalry: 0, archer: 0, navy: 0 };
}

function addTroopMix(a: TroopMix, b: TroopMix): TroopMix {
  return {
    infantry: a.infantry + b.infantry,
    cavalry: a.cavalry + b.cavalry,
    archer: a.archer + b.archer,
    navy: a.navy + b.navy
  };
}

/** 按属性名写回城池，避免用字符串下标改写 City（保持类型收窄）。 */
function withStat(city: City, stat: CityStatName, value: number): City {
  switch (stat) {
    case 'agriculture':
      return { ...city, agriculture: value };
    case 'commerce':
      return { ...city, commerce: value };
    case 'defense':
      return { ...city, defense: value };
    case 'culture':
      return { ...city, culture: value };
    case 'morale':
      return { ...city, morale: value };
    case 'order':
      return { ...city, order: value };
    case 'training':
      return { ...city, training: value };
    default:
      return city;
  }
}

/**
 * 计算出本次指令的确定性结果（预览与执行共用）。
 * 校验顺序：指令 → 城池 → 归属 → 本月是否已执行 → 执行人 → 前置条件 → 资源 → 上限。
 */
export function planDevelop(
  state: GameState,
  actorFactionId: string,
  request: DevelopRequest,
  balance: Balance
): DevelopPlan {
  const config = balance.cityAction.actions[request.action];
  if (!config) {
    return fail('E_INVALID_TARGET', `未知的城池指令：${request.action}`);
  }

  // 可选字段在 schema 中缺省，这里统一给出默认值，避免校验与结算各写一套默认。
  const moraleMin = config.moraleMin ?? 0;
  const moraleMax = config.moraleMax ?? 0;
  const minGarrison = config.minGarrison ?? 0;
  const recruitShare = config.recruitShare ?? 0;
  const foodYieldRatio = config.foodYieldRatio ?? 0;
  const blockedWhenSieged = config.blockedWhenSieged ?? false;

  const city = state.cities[request.cityId];
  if (!city) {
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

  if (blockedWhenSieged && city.siege > 0) {
    return fail('E_PREREQUISITE', `${city.name}被围困，无法${config.name}`);
  }
  if (minGarrison > city.garrison) {
    return fail(
      'E_PREREQUISITE',
      `${config.name}需要驻军 ${minGarrison}，${city.name}当前 ${city.garrison}`
    );
  }
  if (city.gold < config.goldCost) {
    return fail(
      'E_NO_RESOURCE',
      `金不足：${config.name}需要 ${config.goldCost}，${city.name}当前 ${city.gold}`
    );
  }
  if (city.food < config.foodCost) {
    return fail(
      'E_NO_RESOURCE',
      `粮不足：${config.name}需要 ${config.foodCost}，${city.name}当前 ${city.food}`
    );
  }

  const cap =
    config.stat !== null && DEV_STATS.has(config.stat) ? developmentCap(city, balance) : null;
  if (config.stat !== null && cap !== null && city[config.stat] >= cap) {
    return fail(
      'E_PREREQUISITE',
      `${city.name}的${CITY_STAT_LABELS[config.stat]}已达开发上限 ${cap}`
    );
  }

  // 基础值 1 次、浮动 1 次、附带民心 1 次（仅征兵）：次数固定，预览与结算取到同一组随机数。
  const needsMoraleRoll = moraleMin !== 0 || moraleMax !== 0;
  const { values, next: nextRng } = peekFloats(state.rng, needsMoraleRoll ? 3 : 2);
  const baseRoll = values[0] ?? 0;
  const jitterRoll = values[1] ?? 0;
  const moraleRoll = values[2] ?? 0;

  const base = config.baseMin + Math.round((config.baseMax - config.baseMin) * baseRoll);
  const actionConfig = balance.cityAction;
  const jitter =
    actionConfig.jitterMin + (actionConfig.jitterMax - actionConfig.jitterMin) * jitterRoll;
  const efficiency = developEfficiency(
    officerResult.officer,
    balance,
    governorEfficiencyBonus(state, city, balance),
    // 政策 buildSpeed（筑城/兴学）作用到内政效率；预览与结算共用本函数，不会漂移。
    modifiersOf(state, actorFactionId, balance).buildSpeed
  );
  const scale = cityScale(city, balance);
  const rawDelta = Math.floor(base * efficiency * scale * jitter);

  let nextCity = city;
  let statDelta = 0;
  if (config.stat !== null) {
    const upper = cap ?? STAT_MAX;
    const after = clamp(city[config.stat] + rawDelta, 0, upper);
    statDelta = after - city[config.stat];
    nextCity = withStat(nextCity, config.stat, after);
  }

  const moraleDelta = needsMoraleRoll
    ? Math.round(moraleMin + (moraleMax - moraleMin) * moraleRoll)
    : 0;
  if (moraleDelta !== 0) {
    nextCity = { ...nextCity, morale: clamp(nextCity.morale + moraleDelta, 0, STAT_MAX) };
  }

  const manpowerBefore = city.manpower ?? Math.max(0, manpowerCap(city, balance) - city.garrison);
  const desiredGarrison =
    recruitShare > 0 ? Math.round(manpowerCap(city, balance) * recruitShare) : 0;
  const garrisonDelta = Math.min(desiredGarrison, manpowerBefore);
  if (recruitShare > 0 && garrisonDelta <= 0) {
    return fail('E_NO_RESOURCE', `${city.name}兵役池不足，暂时无法征兵`);
  }
  // TODO(balance): 屯田“占用驻军 3 个月”尚未实现，P2 用 pendingEvents/flags 记账补齐。
  const foodGain =
    foodYieldRatio > 0
      ? Math.round(
          forecastCityMonth(city, balance, seasonOfMonth(state.date.month)).foodDelta *
            foodYieldRatio
        )
      : 0;

  const currentMix = cityGarrisonMix(city, balance);
  const trait = balance.factionTraits?.[city.factionId];
  const recruitMix: TroopMix =
    garrisonDelta > 0
      ? trait?.recruitMix !== undefined
        ? weightedTroopMix(garrisonDelta, trait.recruitMix)
        : defaultTroopMix(garrisonDelta, city.terrain, balance, 'recruit')
      : { ...emptyTroopMix() };

  let horseCost = 0;
  const horsesPerCavalry = trait?.horsesPerCavalry ?? 0;
  const horses = state.factions[city.factionId]?.horses ?? 0;
  if (recruitMix.cavalry > 0 && horsesPerCavalry > 0) {
    horseCost = Math.ceil(recruitMix.cavalry * horsesPerCavalry);
    if (horseCost > horses) {
      const affordableCavalry = Math.floor(horses / horsesPerCavalry);
      const removed = recruitMix.cavalry - affordableCavalry;
      recruitMix.cavalry = affordableCavalry;
      recruitMix.infantry += removed;
      horseCost = Math.ceil(affordableCavalry * horsesPerCavalry);
    }
  }
  const currentQuality = city.garrisonQuality ?? {
    rookie: 0,
    veteran: city.garrison,
    elite: 0
  };
  const nextQuality: QualityMix = {
    ...currentQuality,
    rookie: currentQuality.rookie + garrisonDelta
  };

  const qualityUpgrade = config.qualityUpgrade;
  if (qualityUpgrade !== undefined && nextCity.training >= qualityUpgrade.veteranAtTraining) {
    const rookieToVeteran = Math.min(
      nextQuality.rookie,
      Math.ceil(nextQuality.rookie * qualityUpgrade.veteranShare)
    );
    nextQuality.rookie -= rookieToVeteran;
    nextQuality.veteran += rookieToVeteran;
  }
  if (qualityUpgrade !== undefined && nextCity.training >= qualityUpgrade.eliteAtTraining) {
    const veteranToElite = Math.min(
      nextQuality.veteran,
      Math.ceil(nextQuality.veteran * qualityUpgrade.eliteShare)
    );
    nextQuality.veteran -= veteranToElite;
    nextQuality.elite += veteranToElite;
  }

  nextCity = {
    ...nextCity,
    gold: city.gold - config.goldCost,
    food: city.food - config.foodCost + foodGain,
    garrison: city.garrison + garrisonDelta,
    garrisonMix: addTroopMix(currentMix, recruitMix),
    garrisonQuality: nextQuality,
    manpower: Math.max(0, manpowerBefore - garrisonDelta)
  };

  const preview: DevelopPreview = {
    action: request.action,
    label: config.name,
    officerId: officerResult.officer?.id ?? null,
    efficiency,
    cityScale: scale,
    goldCost: config.goldCost,
    foodCost: config.foodCost,
    stat: config.stat,
    statBefore: config.stat === null ? null : city[config.stat],
    statAfter: config.stat === null ? null : nextCity[config.stat],
    statCap: cap,
    delta: statDelta,
    moraleDelta: nextCity.morale - city.morale,
    garrisonDelta,
    foodGain,
    manpowerBefore,
    manpowerAfter: Math.max(0, manpowerBefore - garrisonDelta),
    horseCost,
    recruitMix
  };

  return {
    ok: true,
    city: nextCity,
    rng: nextRng,
    flags: { ...state.flags, [actedKey(city.id)]: monthStamp(state.date) },
    preview
  };
}

/** 执行城池指令：校验失败不改状态；成功后写回城池、随机数 counter、月度标记与日志。 */
export function develop(
  state: GameState,
  actorFactionId: string,
  request: DevelopRequest,
  balance: Balance
): CommandResult {
  const plan = planDevelop(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }

  const { city, rng, flags, preview } = plan;
  return {
    ok: true,
    state: {
      ...state,
      cities: { ...state.cities, [city.id]: city },
      factions:
        preview.horseCost > 0
          ? {
              ...state.factions,
              [actorFactionId]: {
                ...(state.factions[actorFactionId] as (typeof state.factions)[string]),
                horses: Math.max(
                  0,
                  (state.factions[actorFactionId]?.horses ?? 0) - preview.horseCost
                )
              }
            }
          : state.factions,
      rng,
      flags,
      log: appendLog(state, describeDevelop(city.name, preview))
    },
    events: [
      { type: 'city.developed', cityId: city.id, action: request.action, delta: preview.delta }
    ]
  };
}

function describeDevelop(cityName: string, preview: DevelopPreview): string {
  const parts: string[] = [];
  if (preview.stat !== null) {
    parts.push(
      `${CITY_STAT_LABELS[preview.stat]} ${preview.statBefore}→${preview.statAfter}（+${preview.delta}）`
    );
  }
  if (preview.garrisonDelta > 0) {
    parts.push(`驻军 +${preview.garrisonDelta}`);
  }
  if (preview.moraleDelta !== 0) {
    parts.push(`民心 ${preview.moraleDelta > 0 ? '+' : ''}${preview.moraleDelta}`);
  }
  if (preview.foodGain > 0) {
    parts.push(`粮 +${preview.foodGain}`);
  }
  if (preview.goldCost > 0) {
    parts.push(`金 -${preview.goldCost}`);
  }
  if (preview.foodCost > 0) {
    parts.push(`粮 -${preview.foodCost}`);
  }
  if (preview.horseCost > 0) {
    parts.push(`马 -${preview.horseCost}`);
  }
  return `${cityName}：${preview.label}（${parts.join('，')}）`;
}
