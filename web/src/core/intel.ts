/**
 * 情报系统（P2-11）：势力对等级 0–3、斥候/潜入、6 个月到期降级与可见度。
 * 等级存 flags（intel.<A|B>），到期用 pendingEvents；不引入新的 GameState 切片。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { fork, nextFloat } from './rng';
import type { City, CommandResult, DomainEvent, GameDate, GameState, Officer } from './types';

type IntelConfig = Balance['intel'];
type BandConfig = Pick<IntelConfig, 'borderBandLow' | 'borderBandHigh'>;
export type IntelMode = 'recon' | 'infiltrate';

type Failure = {
  ok: false;
  code: 'E_INVALID_TARGET' | 'E_PREREQUISITE' | 'E_NO_RESOURCE';
  message: string;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fail(code: Failure['code'], message: string): Failure {
  return { ok: false, code, message };
}

export function intelKey(a: string, b: string): string {
  return `intel.${[a, b].sort().join('|')}`;
}

function pairOf(payload: { a: string; b: string }): string {
  return intelKey(payload.a, payload.b);
}

function monthIndex(date: GameDate): number {
  return date.year * 12 + date.month - 1;
}

function addMonths(date: GameDate, months: number): GameDate {
  const total = date.year * 12 + (date.month - 1) + months;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

export function isAdjacentFactions(state: GameState, a: string, b: string): boolean {
  if (a === b) {
    return false;
  }
  return Object.values(state.cities).some(
    (city) =>
      city.factionId === a &&
      city.adjacent.some((adjacentId) => state.cities[adjacentId]?.factionId === b)
  );
}

/** 显式 flag 优先；未派斥候时，接壤默认 1 级，否则 0 级。 */
export function intelLevel(state: GameState, viewer: string, target: string): number {
  const stored = state.flags[intelKey(viewer, target)];
  if (typeof stored === 'number') {
    return clamp(Math.trunc(stored), 0, 3);
  }
  return isAdjacentFactions(state, viewer, target) ? 1 : 0;
}

export function setIntelLevel(state: GameState, a: string, b: string, level: number): GameState {
  return {
    ...state,
    flags: { ...state.flags, [intelKey(a, b)]: clamp(Math.trunc(level), 0, 3) }
  };
}

export function garrisonBand(garrison: number, config: BandConfig): 'low' | 'mid' | 'high' {
  if (garrison <= config.borderBandLow) {
    return 'low';
  }
  if (garrison <= config.borderBandHigh) {
    return 'mid';
  }
  return 'high';
}

export function garrisonBandLabel(garrison: number, config: BandConfig): string {
  const band = garrisonBand(garrison, config);
  if (band === 'low') {
    return `≤${config.borderBandLow / 10000}万`;
  }
  if (band === 'mid') {
    return `${config.borderBandLow / 10000}–${config.borderBandHigh / 10000}万`;
  }
  return `>${config.borderBandHigh / 10000}万`;
}

/** AI/区间展示用：只给档位中点，不给精确值。 */
export function garrisonEstimate(garrison: number, config: BandConfig): number {
  const band = garrisonBand(garrison, config);
  if (band === 'low') {
    return config.borderBandLow / 2;
  }
  if (band === 'mid') {
    return (config.borderBandLow + config.borderBandHigh) / 2;
  }
  return config.borderBandHigh * 1.2;
}

export function loyaltyBand(loyalty: number): 'low' | 'mid' | 'high' {
  if (loyalty < 40) {
    return 'low';
  }
  if (loyalty < 70) {
    return 'mid';
  }
  return 'high';
}

export interface CityIntelView {
  cityId: string;
  known: boolean;
  factionId: string | null;
  garrison?: number;
  garrisonBand?: string;
  governorId?: string | null;
  defense?: number;
  officers?: Array<{ id: string; name: string; loyaltyBand: 'low' | 'mid' | 'high' }>;
}

/** 按等级裁剪城池可见信息：0 未知，1 归属+兵力区间，2 精确守备，3 武将+忠诚区间。 */
export function cityIntelView(
  state: GameState,
  viewer: string,
  cityId: string,
  config: BandConfig
): CityIntelView {
  const city = state.cities[cityId];
  if (city === undefined) {
    return { cityId, known: false, factionId: null };
  }
  const level = city.factionId === viewer ? 3 : intelLevel(state, viewer, city.factionId);
  if (level === 0) {
    return { cityId, known: false, factionId: null };
  }
  const view: CityIntelView = {
    cityId,
    known: true,
    factionId: city.factionId,
    garrisonBand: garrisonBandLabel(city.garrison, config)
  };
  if (level >= 2) {
    view.garrison = city.garrison;
    view.governorId = city.governorId;
    view.defense = city.defense;
  }
  if (level >= 3) {
    view.officers = Object.values(state.officers)
      .filter(
        (officer) =>
          officer.alive && officer.factionId === city.factionId && officer.cityId === city.id
      )
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((officer) => ({
        id: officer.id,
        name: officer.name,
        loyaltyBand: loyaltyBand(officer.loyalty)
      }));
  }
  return view;
}

export function canIntrigue(
  state: GameState,
  actor: string,
  target: string,
  config: IntelConfig
): boolean {
  return intelLevel(state, actor, target) >= config.intrigueMinLevel;
}

interface IntelPlan {
  ok: true;
  officer: Officer;
  city: City;
  payer: City;
  gold: number;
  level: number;
  chance: number;
  mode: IntelMode;
}

export function planIntelRecon(
  state: GameState,
  actorFactionId: string,
  request: {
    targetFactionId: string;
    targetCityId: string;
    mode: IntelMode;
    officerId: string;
    gold?: number;
  },
  balance: Balance
): IntelPlan | Failure {
  if (request.mode !== 'recon' && request.mode !== 'infiltrate') {
    return fail('E_INVALID_TARGET', '未知情报模式');
  }
  if (request.targetFactionId === actorFactionId) {
    return fail('E_INVALID_TARGET', '不能侦察本势力');
  }
  const target = state.factions[request.targetFactionId];
  if (target === undefined) {
    return fail('E_INVALID_TARGET', '目标势力不存在');
  }
  const city = state.cities[request.targetCityId];
  if (city === undefined || city.factionId !== request.targetFactionId) {
    return fail('E_INVALID_TARGET', '目标城池不属于目标势力');
  }
  if (!isAdjacentFactions(state, actorFactionId, request.targetFactionId)) {
    return fail('E_PREREQUISITE', '只能侦察接壤势力');
  }
  const officer = state.officers[request.officerId];
  if (
    officer === undefined ||
    !officer.alive ||
    officer.factionId !== actorFactionId ||
    officer.cityId === null
  ) {
    return fail('E_INVALID_TARGET', '执行武将不可用');
  }
  const payer = state.cities[officer.cityId];
  if (payer === undefined || payer.factionId !== actorFactionId) {
    return fail('E_PREREQUISITE', '执行武将不在本势力城池');
  }
  const minIntel =
    request.mode === 'recon' ? balance.intel.reconIntelMin : balance.intel.infiltrateIntelMin;
  if (officer.stats.intel < minIntel) {
    return fail('E_PREREQUISITE', `执行武将智力不足 ${minIntel}`);
  }
  const gold = request.gold ?? balance.intel.reconGoldMin;
  if (
    !Number.isInteger(gold) ||
    gold < balance.intel.reconGoldMin ||
    gold > balance.intel.reconGoldMax
  ) {
    return fail('E_NO_RESOURCE', '侦察费用不在允许范围内');
  }
  if (payer.gold < gold) {
    return fail('E_NO_RESOURCE', `${payer.name}金不足`);
  }
  const level = intelLevel(state, actorFactionId, request.targetFactionId);
  if (request.mode === 'infiltrate' && level < 2) {
    return fail('E_PREREQUISITE', '潜入需要先取得 2 级情报');
  }
  let chance = 1;
  if (request.mode === 'infiltrate') {
    chance =
      balance.intel.infiltrateBaseChance +
      (officer.stats.intel - balance.intel.infiltrateIntelMin) / 100;
    if (city.order >= 70) {
      chance *= 1 - balance.intel.infiltrateOrderPenalty;
    }
    chance = clamp(chance, 0.05, 0.95);
  }
  return {
    ok: true,
    officer,
    city,
    payer,
    gold,
    level,
    chance,
    mode: request.mode
  };
}

export function executeIntelRecon(
  state: GameState,
  actorFactionId: string,
  request: {
    targetFactionId: string;
    targetCityId: string;
    mode: IntelMode;
    officerId: string;
    gold?: number;
  },
  balance: Balance
): CommandResult {
  const plan = planIntelRecon(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const events: DomainEvent[] = [];
  let next: GameState = {
    ...state,
    cities: {
      ...state.cities,
      [plan.payer.id]: { ...plan.payer, gold: plan.payer.gold - plan.gold }
    },
    log: appendLog(
      state,
      `${plan.officer.name}前往${plan.city.name}${plan.mode === 'recon' ? '侦察' : '潜入'}`,
      state.date
    )
  };

  let level = plan.level;
  let success = true;
  if (plan.mode === 'infiltrate') {
    const forked = fork(
      state.rng,
      `intel.${actorFactionId}.${request.targetFactionId}.${plan.city.id}`
    );
    const [roll, advanced] = nextFloat(forked);
    next = { ...next, rng: advanced };
    success = roll < plan.chance;
  }

  if (plan.mode === 'recon') {
    level = Math.max(plan.level, 2);
  } else if (success) {
    level = 3;
  } else {
    const actor = next.factions[actorFactionId];
    if (actor !== undefined) {
      next = {
        ...next,
        factions: {
          ...next.factions,
          [actorFactionId]: {
            ...actor,
            prestige: Math.max(0, actor.prestige - balance.intel.exposePrestigeLoss)
          }
        }
      };
    }
    events.push({
      type: 'intel.exposed',
      target: request.targetFactionId,
      officerId: plan.officer.id
    });
    next = {
      ...next,
      log: appendLog(
        next,
        `${plan.officer.name}潜入${plan.city.name}暴露，声望 -${balance.intel.exposePrestigeLoss}`,
        state.date
      )
    };
  }

  if (success) {
    next = setIntelLevel(next, actorFactionId, request.targetFactionId, level);
    events.push({
      type: 'intel.gained',
      target: request.targetFactionId,
      cityId: plan.city.id,
      level
    });
  }

  if (success) {
    const due = addMonths(state.date, balance.intel.durationMonths);
    const key = intelKey(actorFactionId, request.targetFactionId);
    const scheduleId = `intel-expire-${key}-${monthIndex(due)}`;
    next = {
      ...next,
      pendingEvents: [
        ...next.pendingEvents.filter(
          (event) =>
            !(
              event.eventId === 'intel.expire' &&
              pairOf({
                a: String(event.payload?.a ?? ''),
                b: String(event.payload?.b ?? '')
              }) === key
            )
        ),
        {
          id: scheduleId,
          eventId: 'intel.expire',
          due,
          payload: { a: actorFactionId, b: request.targetFactionId }
        }
      ]
    };
  }

  return { ok: true, state: next, events };
}

export interface IntelExpiryResult {
  state: GameState;
  events: DomainEvent[];
}

/** 回合日期推进后调用：到期 2/3 级降回 1 级。 */
export function resolveIntelExpiry(state: GameState, date: GameDate): IntelExpiryResult {
  let current = state;
  const events: DomainEvent[] = [];
  const due = current.pendingEvents
    .filter(
      (event) =>
        event.eventId === 'intel.expire' &&
        (event.due.year < date.year ||
          (event.due.year === date.year && event.due.month <= date.month))
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const event of due) {
    current = {
      ...current,
      pendingEvents: current.pendingEvents.filter((item) => item.id !== event.id)
    };
    const a = event.payload?.a;
    const b = event.payload?.b;
    if (typeof a !== 'string' || typeof b !== 'string') {
      continue;
    }
    if (intelLevel(current, a, b) >= 2) {
      current = setIntelLevel(current, a, b, 1);
      events.push({ type: 'intel.expired', target: b, level: 1 });
      current = {
        ...current,
        log: appendLog(current, `对${b}的情报降至 1 级`, date)
      };
    }
  }
  return { state: current, events };
}
