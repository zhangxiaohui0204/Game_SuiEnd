/**
 * 事件引擎（P2-07）：受限条件 DSL、选项效果、延迟事件与去重。
 * 事件只通过 pendingEvents 排队；UI 用 event.choose 选择，规则层负责落盘。
 */
import type { Balance } from '../data/schemas';
import { changeRelation, relationOf } from './diplomacy';
import { appendLog } from './log';
import { fork, nextFloat } from './rng';
import type {
  City,
  CommandResult,
  DomainEvent,
  ErrorCode,
  GameDate,
  GameState,
  PendingEvent
} from './types';

type EventConfig = Balance['events'][number];
type EventConditions = EventConfig['conditions'];
type EventOption = EventConfig['options'][number];

type Failure = { ok: false; code: ErrorCode; message: string };

export const EVENT_OFFER = 'event.offer';
export const EVENT_SCHEDULE = 'event.schedule';

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

export function eventFiredKey(eventId: string): string {
  return `event.fired.${eventId}`;
}

export function eventChoiceKey(eventId: string): string {
  return `event.choice.${eventId}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function compareDate(a: GameDate, b: GameDate): number {
  return a.year !== b.year ? a.year - b.year : a.month - b.month;
}

function addMonths(date: GameDate, months: number): GameDate {
  const total = date.year * 12 + (date.month - 1) + months;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function factionSeat(state: GameState, factionId: string): City | null {
  const faction = state.factions[factionId];
  if (faction === undefined) {
    return null;
  }
  const ruler = state.officers[faction.rulerId];
  if (ruler?.cityId !== null && ruler?.cityId !== undefined) {
    const city = state.cities[ruler.cityId];
    if (city !== undefined && city.factionId === factionId) {
      return city;
    }
  }
  return (
    Object.values(state.cities)
      .filter((city) => city.factionId === factionId)
      .sort((a, b) => a.id.localeCompare(b.id))[0] ?? null
  );
}

function factionCities(state: GameState, factionId: string): City[] {
  return Object.values(state.cities).filter((city) => city.factionId === factionId);
}

function conditionsMet(state: GameState, factionId: string, conditions: EventConditions): boolean {
  const faction = state.factions[factionId];
  const cities = factionCities(state, factionId);
  if (faction === undefined || cities.length === 0) {
    return false;
  }
  if (conditions.minCities !== undefined && cities.length < conditions.minCities) {
    return false;
  }
  if (conditions.maxCities !== undefined && cities.length > conditions.maxCities) {
    return false;
  }
  const totalGold = cities.reduce((sum, city) => sum + city.gold, 0);
  const totalFood = cities.reduce((sum, city) => sum + city.food, 0);
  if (conditions.minGold !== undefined && totalGold < conditions.minGold) {
    return false;
  }
  if (conditions.minFood !== undefined && totalFood < conditions.minFood) {
    return false;
  }
  if (conditions.minPrestige !== undefined && faction.prestige < conditions.minPrestige) {
    return false;
  }
  if (
    conditions.maxMorale !== undefined &&
    cities.some((city) => city.morale > conditions.maxMorale!)
  ) {
    return false;
  }
  if (
    conditions.relationBelow !== undefined &&
    relationOf(state, factionId, conditions.relationBelow.targetFactionId) >=
      conditions.relationBelow.value
  ) {
    return false;
  }
  if (conditions.flag !== undefined && state.flags[conditions.flag] === undefined) {
    return false;
  }
  if (conditions.notFlag !== undefined && state.flags[conditions.notFlag] !== undefined) {
    return false;
  }
  return true;
}

function removePending(state: GameState, id: string): GameState {
  return {
    ...state,
    pendingEvents: state.pendingEvents.filter((event) => event.id !== id)
  };
}

function offerEvent(
  state: GameState,
  balance: Balance,
  eventId: string,
  date: GameDate
): { state: GameState; event: DomainEvent } | null {
  if (state.flags[eventFiredKey(eventId)] !== undefined) {
    return null;
  }
  const config = balance.events.find((event) => event.id === eventId);
  if (config === undefined) {
    return null;
  }
  const offer: PendingEvent = {
    id: `event-offer-${eventId}`,
    eventId: EVENT_OFFER,
    due: { ...date },
    payload: { eventId }
  };
  return {
    state: {
      ...state,
      pendingEvents: [...state.pendingEvents, offer],
      flags: { ...state.flags, [eventFiredKey(eventId)]: 1 },
      log: appendLog(state, `事件：${config.name}`, date)
    },
    event: { type: 'event.show', eventId }
  };
}

export interface EventRoll {
  state: GameState;
  events: DomainEvent[];
}

/**
 * 条件不满足的延迟事件转通用降级事件；只在 fallback 本身条件满足时触发。
 * 返回 null 表示原事件与降级事件都无法触发。
 */
function offerScheduledWithFallback(
  state: GameState,
  balance: Balance,
  config: EventConfig,
  date: GameDate
): { state: GameState; events: DomainEvent[] } | null {
  if (conditionsMet(state, state.playerFactionId, config.conditions)) {
    const offered = offerEvent(state, balance, config.id, date);
    return offered === null ? null : { state: offered.state, events: [offered.event] };
  }
  if (config.fallbackEventId === undefined) {
    return null;
  }
  const fallback = balance.events.find((event) => event.id === config.fallbackEventId);
  if (fallback === undefined || !conditionsMet(state, state.playerFactionId, fallback.conditions)) {
    return null;
  }
  const offered = offerEvent(state, balance, fallback.id, date);
  if (offered === null) {
    return null;
  }
  const logged = appendLog(offered.state, `${config.name}条件不满足，转入${fallback.name}`, date);
  return {
    state: { ...offered.state, log: logged },
    events: [
      {
        type: 'event.fallback',
        eventId: config.id,
        fallbackEventId: fallback.id
      },
      offered.event
    ]
  };
}

/** 从随机事件池按 weight 抽 1 个；使用独立 events RNG 流。 */
function offerRandomEvent(
  state: GameState,
  balance: Balance,
  date: GameDate
): { state: GameState; events: DomainEvent[] } | null {
  const hasPendingRandom = state.pendingEvents.some((pending) => {
    if (pending.eventId !== EVENT_OFFER) {
      return false;
    }
    const eventId = pending.payload?.eventId;
    return (
      typeof eventId === 'string' &&
      balance.events.find((event) => event.id === eventId)?.category === 'random'
    );
  });
  if (hasPendingRandom) {
    return null;
  }

  const candidates = balance.events
    .filter(
      (event) =>
        event.category === 'random' &&
        event.scheduledOnly !== true &&
        state.flags[eventFiredKey(event.id)] === undefined &&
        conditionsMet(state, state.playerFactionId, event.conditions)
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  if (candidates.length === 0) {
    return null;
  }

  const forkRng = fork(state.rng, 'events');
  const [roll, nextRng] = nextFloat(forkRng);
  const withRng: GameState = {
    ...state,
    rng: {
      ...state.rng,
      forks: { ...state.rng.forks, events: nextRng.counter }
    }
  };

  const totalWeight = candidates.reduce((sum, event) => sum + (event.weight ?? 1), 0);
  let threshold = roll * totalWeight;
  let picked = candidates[candidates.length - 1]!;
  for (const candidate of candidates) {
    threshold -= candidate.weight ?? 1;
    if (threshold <= 0) {
      picked = candidate;
      break;
    }
  }

  const offered = offerEvent(withRng, balance, picked.id, date);
  return offered === null ? null : { state: offered.state, events: [offered.event] };
}

/** 到期延迟事件 + 条件触发；历史事件全量、随机事件每回合最多 1 个。 */
export function rollEvents(state: GameState, balance: Balance, date: GameDate): EventRoll {
  let current = state;
  const events: DomainEvent[] = [];

  const dueSchedules = current.pendingEvents
    .filter((event) => event.eventId === EVENT_SCHEDULE && compareDate(event.due, date) <= 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const schedule of dueSchedules) {
    current = removePending(current, schedule.id);
    const eventId = schedule.payload?.eventId;
    if (typeof eventId !== 'string') {
      continue;
    }
    const config = balance.events.find((event) => event.id === eventId);
    if (config === undefined) {
      continue;
    }
    const offered = offerScheduledWithFallback(current, balance, config, date);
    if (offered !== null) {
      current = offered.state;
      events.push(...offered.events);
    }
  }

  for (const config of [...balance.events].sort((a, b) => a.id.localeCompare(b.id))) {
    if (config.category !== 'historical' || config.scheduledOnly === true) {
      continue;
    }
    if (current.flags[eventFiredKey(config.id)] !== undefined) {
      continue;
    }
    if (!conditionsMet(current, current.playerFactionId, config.conditions)) {
      continue;
    }
    const offered = offerEvent(current, balance, config.id, date);
    if (offered !== null) {
      current = offered.state;
      events.push(offered.event);
    }
  }

  const randomOffered = offerRandomEvent(current, balance, date);
  if (randomOffered !== null) {
    current = randomOffered.state;
    events.push(...randomOffered.events);
  }

  return { state: current, events };
}

interface EventChoicePlan {
  ok: true;
  config: EventConfig;
  option: EventOption;
  offer: PendingEvent;
}

export function planEventChoice(
  state: GameState,
  actorFactionId: string,
  request: { eventId: string; optionId: string },
  balance: Balance
): EventChoicePlan | Failure {
  if (actorFactionId !== state.playerFactionId) {
    return fail('E_NOT_OWNER', '只有玩家势力可以处理事件');
  }
  const offer = state.pendingEvents.find(
    (event) => event.eventId === EVENT_OFFER && event.payload?.eventId === request.eventId
  );
  if (offer === undefined) {
    return fail('E_PREREQUISITE', '该事件当前没有待选项');
  }
  const config = balance.events.find((event) => event.id === request.eventId);
  if (config === undefined) {
    return fail('E_INVALID_TARGET', `未知事件：${request.eventId}`);
  }
  const option = config.options.find((item) => item.id === request.optionId);
  if (option === undefined) {
    return fail('E_INVALID_TARGET', `未知事件选项：${request.optionId}`);
  }
  return { ok: true, config, option, offer };
}

function applyEventEffects(
  state: GameState,
  factionId: string,
  config: EventConfig,
  option: EventOption,
  date: GameDate
): GameState {
  let next = state;
  const effects = option.effects;
  const seat = factionSeat(next, factionId);
  if (seat !== null && (effects.gold !== undefined || effects.food !== undefined)) {
    const city = next.cities[seat.id];
    if (city !== undefined) {
      next = {
        ...next,
        cities: {
          ...next.cities,
          [city.id]: {
            ...city,
            gold: Math.max(0, city.gold + (effects.gold ?? 0)),
            food: Math.max(0, city.food + (effects.food ?? 0))
          }
        }
      };
    }
  }

  if (effects.morale !== undefined || effects.order !== undefined) {
    const cities = { ...next.cities };
    for (const city of Object.values(cities)) {
      if (city.factionId !== factionId) {
        continue;
      }
      cities[city.id] = {
        ...city,
        morale: clamp(city.morale + (effects.morale ?? 0), 0, 100),
        order: clamp(city.order + (effects.order ?? 0), 0, 100)
      };
    }
    next = { ...next, cities };
  }

  if (effects.loyalty !== undefined) {
    const faction = next.factions[factionId];
    const officers = { ...next.officers };
    for (const officer of Object.values(officers)) {
      if (officer.factionId !== factionId || !officer.alive || officer.id === faction?.rulerId) {
        continue;
      }
      officers[officer.id] = {
        ...officer,
        loyalty: clamp(officer.loyalty + effects.loyalty, 0, 100)
      };
    }
    next = { ...next, officers };
  }

  if (effects.prestige !== undefined || effects.legitimacy !== undefined) {
    const faction = next.factions[factionId];
    if (faction !== undefined) {
      next = {
        ...next,
        factions: {
          ...next.factions,
          [factionId]: {
            ...faction,
            prestige: clamp(faction.prestige + (effects.prestige ?? 0), 0, 100),
            legitimacy: clamp(faction.legitimacy + (effects.legitimacy ?? 0), 0, 100)
          }
        }
      };
    }
  }

  if (effects.relation !== undefined) {
    next = changeRelation(
      next,
      factionId,
      effects.relation.targetFactionId,
      effects.relation.delta
    );
  }

  if (effects.setFlag !== undefined || effects.clearFlag !== undefined) {
    const flags = { ...next.flags };
    if (effects.setFlag !== undefined) {
      flags[effects.setFlag] = 1;
    }
    if (effects.clearFlag !== undefined) {
      delete flags[effects.clearFlag];
    }
    next = { ...next, flags };
  }

  if (effects.schedule !== undefined) {
    const schedule: PendingEvent = {
      id: `event-schedule-${config.id}-${option.id}`,
      eventId: EVENT_SCHEDULE,
      due: addMonths(date, effects.schedule.months),
      payload: { eventId: effects.schedule.eventId }
    };
    next = {
      ...next,
      pendingEvents: [...next.pendingEvents.filter((event) => event.id !== schedule.id), schedule]
    };
  }

  return next;
}

/** 执行事件选项：应用效果、移除 offer、记录选择与 fired 去重。 */
export function chooseEvent(
  state: GameState,
  actorFactionId: string,
  request: { eventId: string; optionId: string },
  balance: Balance
): CommandResult {
  const plan = planEventChoice(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  let next = removePending(state, plan.offer.id);
  next = applyEventEffects(next, actorFactionId, plan.config, plan.option, state.date);
  const choiceIndex = plan.config.options.findIndex((item) => item.id === plan.option.id);
  next = {
    ...next,
    flags: {
      ...next.flags,
      [eventChoiceKey(plan.config.id)]: choiceIndex
    },
    log: appendLog(next, `${plan.config.name}：${plan.option.label}`, state.date)
  };
  return {
    ok: true,
    state: next,
    events: [
      {
        type: 'event.resolved',
        eventId: plan.config.id,
        optionId: plan.option.id
      }
    ]
  };
}
