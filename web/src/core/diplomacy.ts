/**
 * 外交（P2-05）：关系值、9 类动作、次月答复、条约 tick、宣战撕约与和平吞并。
 * 只读写 relation/treaty/pendingEvents/factions，不直接改 UI 或 AI。
 */
import type { Balance } from '../data/schemas';
import { canIntrigue } from './intel';
import { appendLog } from './log';
import type {
  City,
  CommandResult,
  DiploAction,
  DiploOffer,
  DomainEvent,
  ErrorCode,
  Faction,
  GameDate,
  GameState,
  Officer,
  PendingEvent,
  Treaty,
  TreatyType
} from './types';

type Failure = { ok: false; code: ErrorCode; message: string };

export const DIPLOMACY_REPLY_EVENT = 'diplomacy.reply';

const ACTIONS: DiploAction[] = [
  'gift',
  'alliance',
  'truce',
  'marriage',
  'vassal',
  'persuade',
  'borrow',
  'intrigue',
  'declare_war'
];

export const ACTION_LABELS: Record<DiploAction, string> = {
  gift: '送礼',
  alliance: '同盟',
  truce: '停战',
  marriage: '联姻',
  vassal: '称臣',
  persuade: '劝降',
  borrow: '借兵',
  intrigue: '离间',
  declare_war: '宣战'
};

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

function clampRelation(value: number): number {
  return Math.min(100, Math.max(-100, value));
}

function clampStat(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** 关系键固定为 A|B（字典序），保证同一对势力只有一份记录。 */
export function relationKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

export function relationOf(state: GameState, a: string, b: string): number {
  return state.relations[relationKey(a, b)] ?? 0;
}

export function changeRelation(state: GameState, a: string, b: string, delta: number): GameState {
  const key = relationKey(a, b);
  return {
    ...state,
    relations: {
      ...state.relations,
      [key]: clampRelation((state.relations[key] ?? 0) + delta)
    }
  };
}

export type DiploAttitude = 'allied' | 'friendly' | 'neutral' | 'wary' | 'hostile';

/** 供 UI/P2-08a 使用的态度档位。 */
function atWar(state: GameState, a: string, b: string): boolean {
  return state.flags[`diplomacy.war.${relationKey(a, b)}`] !== undefined;
}

export function attitudeOf(state: GameState, a: string, b: string): DiploAttitude {
  if (findTreaty(state, a, b, 'alliance') !== null) {
    return 'allied';
  }
  if (atWar(state, a, b)) {
    return 'hostile';
  }
  const relation = relationOf(state, a, b);
  if (relation >= 30) {
    return 'friendly';
  }
  if (relation <= -50) {
    return 'hostile';
  }
  if (relation <= -20) {
    return 'wary';
  }
  return 'neutral';
}

export function treatiesBetween(state: GameState, a: string, b: string): Treaty[] {
  return state.treaties.filter(
    (treaty) => (treaty.a === a && treaty.b === b) || (treaty.a === b && treaty.b === a)
  );
}

export function findTreaty(
  state: GameState,
  a: string,
  b: string,
  type: TreatyType
): Treaty | null {
  return treatiesBetween(state, a, b).find((treaty) => treaty.type === type) ?? null;
}

function treatyId(type: TreatyType, a: string, b: string, date: GameDate): string {
  return `treaty-${type}-${a}-${b}-${date.year}${date.month}`;
}

export function addTreaty(
  state: GameState,
  type: TreatyType,
  a: string,
  b: string,
  months: number,
  date: GameDate
): GameState {
  if (findTreaty(state, a, b, type) !== null) {
    return state;
  }
  const treaty: Treaty = {
    id: treatyId(type, a, b, date),
    a,
    b,
    type,
    monthsLeft: months
  };
  return { ...state, treaties: [...state.treaties, treaty] };
}

export interface DiplomacyTick {
  state: GameState;
  events: DomainEvent[];
}

/** 月度 tick：关系向 0 衰减；条约倒计时，到期移除。 */
export function tickDiplomacy(state: GameState, balance: Balance): DiplomacyTick {
  const relations: Record<string, number> = {};
  for (const [key, value] of Object.entries(state.relations)) {
    const decay = balance.diplomacy.relationDecayPerMonth;
    if (value > 0) {
      relations[key] = Math.max(0, value - decay);
    } else if (value < 0) {
      relations[key] = Math.min(0, value + decay);
    } else {
      relations[key] = 0;
    }
  }

  const events: DomainEvent[] = [];
  const treaties: Treaty[] = [];
  for (const treaty of state.treaties) {
    const aAlive = state.factions[treaty.a] !== undefined && cityCount(state, treaty.a) > 0;
    const bAlive = state.factions[treaty.b] !== undefined && cityCount(state, treaty.b) > 0;
    const monthsLeft = treaty.monthsLeft - 1;
    if (!aAlive || !bAlive || monthsLeft <= 0) {
      events.push({
        type: 'treaty.expired',
        treatyId: treaty.id,
        treatyType: treaty.type,
        a: treaty.a,
        b: treaty.b
      });
    } else {
      treaties.push({ ...treaty, monthsLeft });
    }
  }
  return { state: { ...state, relations, treaties }, events };
}

function nextMonth(date: GameDate): GameDate {
  return date.month === 12
    ? { year: date.year + 1, month: 1 }
    : { year: date.year, month: date.month + 1 };
}

function monthKey(date: GameDate): number {
  return date.year * 100 + date.month;
}

function isDiploAction(value: string): value is DiploAction {
  return (ACTIONS as string[]).includes(value);
}

function cityCount(state: GameState, factionId: string): number {
  return Object.values(state.cities).filter((city) => city.factionId === factionId).length;
}

/** 外交所在地：优先君主所在城，否则势力城池按 id 字典序第一座。 */
export function diplomaticSeat(state: GameState, factionId: string): City | null {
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

interface DiplomacyPlan {
  ok: true;
  actor: Faction;
  target: Faction;
  seat: City;
  cost: number;
  gold: number;
  officer?: Officer;
}

/** 动作校验；can() 与执行共用。 */
export function planDiplomacyAction(
  state: GameState,
  actorFactionId: string,
  request: { targetFactionId: string; action: DiploAction; offer?: DiploOffer },
  balance: Balance
): DiplomacyPlan | Failure {
  const actor = state.factions[actorFactionId];
  if (actor === undefined) {
    return fail('E_NOT_OWNER', '执行方势力不存在');
  }
  if (request.targetFactionId === actorFactionId) {
    return fail('E_INVALID_TARGET', '不能对自己采取外交动作');
  }
  const target = state.factions[request.targetFactionId];
  if (target === undefined || cityCount(state, request.targetFactionId) === 0) {
    return fail('E_INVALID_TARGET', '目标势力不存在或已灭亡');
  }
  if (state.flags[`diplomacy.acted.${actorFactionId}`] === monthKey(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已经执行过外交动作');
  }
  if (!isDiploAction(request.action)) {
    return fail('E_INVALID_TARGET', `未知外交动作：${request.action satisfies string}`);
  }
  const seat = diplomaticSeat(state, actorFactionId);
  if (seat === null) {
    return fail('E_PREREQUISITE', '本势力没有可用的外交城池');
  }
  const config = balance.diplomacy;
  const relation = relationOf(state, actorFactionId, request.targetFactionId);
  let cost = 0;
  let gold = 0;

  switch (request.action) {
    case 'gift': {
      gold = request.offer?.gold ?? config.giftGold;
      if (!Number.isInteger(gold) || gold < config.giftGold) {
        return fail('E_NO_RESOURCE', `送礼至少需要 ${config.giftGold} 金`);
      }
      if (seat.gold < gold) {
        return fail('E_NO_RESOURCE', `${seat.name}金不足`);
      }
      cost = gold;
      break;
    }
    case 'intrigue': {
      if (!canIntrigue(state, actorFactionId, request.targetFactionId, balance.intel)) {
        return fail('E_PREREQUISITE', `情报等级不足 ${balance.intel.intrigueMinLevel}，无法离间`);
      }
      cost = config.intrigueGold;
      if (seat.gold < cost) {
        return fail('E_NO_RESOURCE', `${seat.name}金不足`);
      }
      const officerId = request.offer?.officerId;
      if (officerId === undefined) {
        return fail('E_INVALID_TARGET', '离间必须指定目标武将');
      }
      const officer = state.officers[officerId];
      if (
        officer === undefined ||
        !officer.alive ||
        officer.factionId !== request.targetFactionId ||
        officer.cityId === null
      ) {
        return fail('E_INVALID_TARGET', '离间目标武将不可用');
      }
      if (target.rulerId === officerId) {
        return fail('E_PREREQUISITE', '不能离间君主');
      }
      break;
    }
    case 'borrow': {
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '交战中无法借兵');
      }
      cost = config.borrowGold;
      if (seat.gold < cost) {
        return fail('E_NO_RESOURCE', `${seat.name}金不足`);
      }
      const targetSeat = diplomaticSeat(state, request.targetFactionId);
      if (targetSeat === null || targetSeat.garrison < config.borrowTroops) {
        return fail('E_NO_RESOURCE', '目标势力没有足够的驻军可借');
      }
      break;
    }
    case 'alliance':
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '交战中无法结盟');
      }
      if (findTreaty(state, actorFactionId, request.targetFactionId, 'alliance') !== null) {
        return fail('E_PREREQUISITE', '双方已有同盟条约');
      }
      if (relation < config.allianceRelationMin) {
        return fail('E_PREREQUISITE', '关系不足，无法派出同盟使者');
      }
      break;
    case 'truce':
      if (
        findTreaty(state, actorFactionId, request.targetFactionId, 'alliance') !== null ||
        findTreaty(state, actorFactionId, request.targetFactionId, 'truce') !== null
      ) {
        return fail('E_PREREQUISITE', '双方已处于和平或停战状态');
      }
      break;
    case 'marriage':
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '交战中无法联姻');
      }
      if (findTreaty(state, actorFactionId, request.targetFactionId, 'marriage') !== null) {
        return fail('E_PREREQUISITE', '双方已有联姻');
      }
      if (relation < config.marriageRelationMin) {
        return fail('E_PREREQUISITE', '关系不足，无法提出联姻');
      }
      break;
    case 'vassal':
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '交战中无法要求称臣');
      }
      if (findTreaty(state, actorFactionId, request.targetFactionId, 'vassal') !== null) {
        return fail('E_PREREQUISITE', '双方已有称臣关系');
      }
      if (relation < config.vassalRelationMin) {
        return fail('E_PREREQUISITE', '关系不足，无法要求称臣');
      }
      break;
    case 'persuade': {
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '交战中无法劝降');
      }
      if (
        request.targetFactionId === state.playerFactionId &&
        actorFactionId !== state.playerFactionId
      ) {
        return fail('E_PREREQUISITE', '不能劝降玩家势力');
      }
      if (cityCount(state, request.targetFactionId) !== 1) {
        return fail('E_PREREQUISITE', '只能劝降仅剩一城的势力');
      }
      if (target.prestige + 20 > actor.prestige) {
        return fail('E_PREREQUISITE', '目标声望过高，不会归降');
      }
      if (relation < config.persuadeRelationMin) {
        return fail('E_PREREQUISITE', '关系不足，无法劝降');
      }
      break;
    }
    case 'declare_war': {
      if (atWar(state, actorFactionId, request.targetFactionId)) {
        return fail('E_PREREQUISITE', '双方已处于战争状态');
      }
      const vassalTreaty = treatiesBetween(state, actorFactionId, request.targetFactionId).find(
        (treaty) => treaty.type === 'vassal'
      );
      if (
        vassalTreaty !== undefined &&
        vassalTreaty.a === actorFactionId &&
        vassalTreaty.b === request.targetFactionId
      ) {
        return fail('E_PREREQUISITE', '附庸不能向宗主宣战');
      }
      break;
    }
    default:
      return fail('E_INVALID_TARGET', '未知外交动作');
  }

  let officer: Officer | undefined;
  if (request.action === 'intrigue' && request.offer?.officerId !== undefined) {
    officer = state.officers[request.offer.officerId];
  }
  return { ok: true, actor, target, seat, cost, gold, officer };
}

function pendingReply(
  state: GameState,
  actorFactionId: string,
  request: { targetFactionId: string; action: DiploAction; offer?: DiploOffer }
): PendingEvent {
  return {
    id: `diplo-${monthKey(state.date)}-${actorFactionId}-${request.targetFactionId}-${request.action}`,
    eventId: DIPLOMACY_REPLY_EVENT,
    due: nextMonth(state.date),
    payload: {
      actorFactionId,
      targetFactionId: request.targetFactionId,
      action: request.action,
      offer: request.offer ?? {}
    }
  };
}

/** 执行外交动作；立即动作直接改关系/忠诚/声望，条约类进入次月答复。 */
export function executeDiplomacyAction(
  state: GameState,
  actorFactionId: string,
  request: { targetFactionId: string; action: DiploAction; offer?: DiploOffer },
  balance: Balance
): CommandResult {
  const plan = planDiplomacyAction(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }

  let next: GameState = {
    ...state,
    flags: {
      ...state.flags,
      [`diplomacy.acted.${actorFactionId}`]: monthKey(state.date)
    }
  };
  if (plan.cost > 0) {
    const seat = next.cities[plan.seat.id];
    if (seat !== undefined) {
      next = {
        ...next,
        cities: {
          ...next.cities,
          [seat.id]: { ...seat, gold: seat.gold - plan.cost }
        }
      };
    }
  }

  const actorName = plan.actor.name;
  const targetName = plan.target.name;
  const events: DomainEvent[] = [];

  if (request.action === 'gift') {
    const gain = Math.min(
      balance.diplomacy.giftRelationMax,
      Math.max(
        1,
        Math.round((plan.gold / balance.diplomacy.giftGold) * balance.diplomacy.giftRelation)
      )
    );
    next = changeRelation(next, actorFactionId, request.targetFactionId, gain);
    next = {
      ...next,
      log: appendLog(
        next,
        `${actorName}向${targetName}送礼 ${plan.gold}，关系 +${gain}`,
        state.date
      )
    };
    return { ok: true, state: next, events };
  }

  if (request.action === 'intrigue') {
    const officer = plan.officer;
    if (officer !== undefined) {
      next = {
        ...next,
        officers: {
          ...next.officers,
          [officer.id]: {
            ...officer,
            loyalty: clampStat(officer.loyalty - balance.diplomacy.intrigueLoyalty)
          }
        }
      };
    }
    next = changeRelation(
      next,
      actorFactionId,
      request.targetFactionId,
      balance.diplomacy.intrigueRelation
    );
    next = {
      ...next,
      log: appendLog(
        next,
        `${actorName}离间${targetName}，${plan.officer?.name ?? '目标'}忠诚下降`,
        state.date
      )
    };
    return { ok: true, state: next, events };
  }

  if (request.action === 'declare_war') {
    const broken = treatiesBetween(next, actorFactionId, request.targetFactionId);
    next = {
      ...next,
      treaties: next.treaties.filter((treaty) => !broken.some((item) => item.id === treaty.id))
    };
    next = changeRelation(
      next,
      actorFactionId,
      request.targetFactionId,
      balance.diplomacy.declareWarRelation
    );
    const loss =
      balance.diplomacy.declareWarPrestigeLoss +
      broken.length * balance.diplomacy.breakTreatyPrestigeLoss;
    const actor = next.factions[actorFactionId];
    next = {
      ...next,
      factions: {
        ...next.factions,
        [actorFactionId]: {
          ...actor,
          prestige: Math.max(0, actor.prestige - loss)
        }
      },
      flags: {
        ...next.flags,
        [`diplomacy.war.${relationKey(actorFactionId, request.targetFactionId)}`]: monthKey(
          state.date
        )
      },
      log: appendLog(next, `${actorName}向${targetName}宣战，声望 -${loss}`, state.date)
    };
    events.push({
      type: 'diplomacy.declared',
      actor: actorFactionId,
      target: request.targetFactionId
    });
    for (const treaty of broken) {
      events.push({
        type: 'treaty.broken',
        treatyId: treaty.id,
        treatyType: treaty.type,
        a: treaty.a,
        b: treaty.b,
        by: actorFactionId
      });
    }
    return { ok: true, state: next, events };
  }

  next = {
    ...next,
    pendingEvents: [...next.pendingEvents, pendingReply(next, actorFactionId, request)],
    log: appendLog(
      next,
      `${actorName}向${targetName}派出${ACTION_LABELS[request.action]}使者，次月答复`,
      state.date
    )
  };
  return { ok: true, state: next, events };
}

interface ReplyPayload {
  actorFactionId: string;
  targetFactionId: string;
  action: DiploAction;
  offer: DiploOffer;
}

function parseReply(payload: Record<string, unknown> | undefined): ReplyPayload | null {
  if (
    payload === undefined ||
    typeof payload.actorFactionId !== 'string' ||
    typeof payload.targetFactionId !== 'string' ||
    typeof payload.action !== 'string' ||
    !isDiploAction(payload.action)
  ) {
    return null;
  }
  return {
    actorFactionId: payload.actorFactionId,
    targetFactionId: payload.targetFactionId,
    action: payload.action,
    offer: isRecord(payload.offer) ? (payload.offer as DiploOffer) : {}
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareDate(a: GameDate, b: GameDate): number {
  return a.year !== b.year ? a.year - b.year : a.month - b.month;
}

function removePending(state: GameState, id: string): GameState {
  return {
    ...state,
    pendingEvents: state.pendingEvents.filter((event) => event.id !== id)
  };
}

function replyAccepted(state: GameState, payload: ReplyPayload, balance: Balance): boolean {
  const actor = state.factions[payload.actorFactionId];
  const target = state.factions[payload.targetFactionId];
  if (
    actor === undefined ||
    target === undefined ||
    cityCount(state, actor.id) === 0 ||
    cityCount(state, target.id) === 0
  ) {
    return false;
  }
  if (payload.action !== 'truce' && atWar(state, actor.id, target.id)) {
    return false;
  }
  const relation = relationOf(state, actor.id, target.id);
  switch (payload.action) {
    case 'alliance':
      return relation >= balance.diplomacy.allianceAcceptRelation;
    case 'truce':
      return relation >= balance.diplomacy.truceAcceptRelation;
    case 'marriage':
      return relation >= balance.diplomacy.marriageAcceptRelation;
    case 'vassal':
      return (
        cityCount(state, target.id) <= cityCount(state, actor.id) &&
        target.prestige <= actor.prestige &&
        relation >= balance.diplomacy.vassalRelationMin
      );
    case 'persuade':
      return (
        cityCount(state, target.id) === 1 &&
        target.prestige + 20 <= actor.prestige &&
        relation >= balance.diplomacy.persuadeRelationMin
      );
    case 'borrow': {
      const targetSeat = diplomaticSeat(state, target.id);
      return (
        relation >= balance.diplomacy.borrowRelationMin &&
        targetSeat !== null &&
        targetSeat.garrison >= balance.diplomacy.borrowTroops
      );
    }
    default:
      return false;
  }
}

/** 和平吞并：目标城池/武将/军团转入主动方，删除目标势力及关联记录。 */
export function annexFaction(
  state: GameState,
  actorFactionId: string,
  targetFactionId: string
): GameState {
  const actor = state.factions[actorFactionId];
  const target = state.factions[targetFactionId];
  if (actor === undefined || target === undefined) {
    return state;
  }

  const cities: GameState['cities'] = {};
  for (const [id, city] of Object.entries(state.cities)) {
    cities[id] = city.factionId === targetFactionId ? { ...city, factionId: actorFactionId } : city;
  }

  const officers: GameState['officers'] = {};
  for (const [id, officer] of Object.entries(state.officers)) {
    officers[id] =
      officer.factionId === targetFactionId ? { ...officer, factionId: actorFactionId } : officer;
  }

  const armies: GameState['armies'] = {};
  for (const [id, army] of Object.entries(state.armies)) {
    armies[id] = army.factionId === targetFactionId ? { ...army, factionId: actorFactionId } : army;
  }

  const factions = { ...state.factions };
  delete factions[targetFactionId];

  const treaties = state.treaties.filter(
    (treaty) => treaty.a !== targetFactionId && treaty.b !== targetFactionId
  );
  const relations = Object.fromEntries(
    Object.entries(state.relations).filter(([key]) => !key.split('|').includes(targetFactionId))
  );
  const pendingEvents = state.pendingEvents.filter((event) => {
    const payload = event.payload;
    return !(
      payload !== undefined &&
      (payload.actorFactionId === targetFactionId || payload.targetFactionId === targetFactionId)
    );
  });
  // 政策槽位有限：目标政策转入主动方时寻找空槽；无空槽或同 id 已存在则放弃。
  const policies = state.policies.filter((policy) => policy.factionId !== targetFactionId);
  const usedSlots = new Set(
    policies.filter((policy) => policy.factionId === actorFactionId).map((policy) => policy.slot)
  );
  const usedIds = new Set(
    policies.filter((policy) => policy.factionId === actorFactionId).map((policy) => policy.id)
  );
  for (const policy of state.policies.filter((item) => item.factionId === targetFactionId)) {
    if (usedIds.has(policy.id)) {
      continue;
    }
    const slot = [0, 1, 2].find((candidate) => !usedSlots.has(candidate));
    if (slot === undefined) {
      continue;
    }
    usedSlots.add(slot);
    usedIds.add(policy.id);
    policies.push({ ...policy, factionId: actorFactionId, slot });
  }
  const inventories = { ...state.inventories };
  const targetInventory = inventories[targetFactionId] ?? [];
  inventories[actorFactionId] = [...(inventories[actorFactionId] ?? []), ...targetInventory];
  delete inventories[targetFactionId];
  const personnel = {
    ...state.personnel,
    captives: state.personnel.captives.map((captive) =>
      captive.holderFactionId === targetFactionId
        ? { ...captive, holderFactionId: actorFactionId }
        : captive
    )
  };
  const warKey = `diplomacy.war.${relationKey(actorFactionId, targetFactionId)}`;
  const flags = { ...state.flags };
  delete flags[warKey];

  return {
    ...state,
    factions,
    flags,
    cities,
    officers,
    armies,
    treaties,
    relations,
    pendingEvents,
    policies,
    inventories,
    personnel,
    log: appendLog(state, `${target.name}归降${actor.name}`, state.date)
  };
}

/** 次月答复：按 id 排序处理到期事件；接受则加条约/借兵/吞并，拒绝则降关系。 */
export function resolveDiplomacyReplies(
  state: GameState,
  date: GameDate,
  balance: Balance
): { state: GameState; events: DomainEvent[] } {
  let current = state;
  const events: DomainEvent[] = [];
  const due = current.pendingEvents
    .filter((event) => event.eventId === DIPLOMACY_REPLY_EVENT && compareDate(event.due, date) <= 0)
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const event of due) {
    const payload = parseReply(event.payload);
    if (payload === null) {
      current = removePending(current, event.id);
      continue;
    }
    const actor = current.factions[payload.actorFactionId];
    const target = current.factions[payload.targetFactionId];
    if (actor === undefined || target === undefined) {
      current = removePending(current, event.id);
      continue;
    }

    const accepted = replyAccepted(current, payload, balance);
    if (accepted) {
      current = applyReply(current, payload, date, balance);
    } else {
      current = changeRelation(
        current,
        payload.actorFactionId,
        payload.targetFactionId,
        -balance.diplomacy.rejectRelation
      );
    }
    current = {
      ...current,
      log: appendLog(
        current,
        `${actor.name}与${target.name}的${ACTION_LABELS[payload.action]}${accepted ? '达成' : '被拒绝'}`,
        date
      )
    };
    events.push({
      type: 'diplomacy.replied',
      target: payload.targetFactionId,
      action: payload.action,
      accepted
    });
    if (accepted && payload.action === 'persuade') {
      events.push({ type: 'faction.eliminated', factionId: payload.targetFactionId });
    }
    current = removePending(current, event.id);
  }

  return { state: current, events };
}

function applyReply(
  state: GameState,
  payload: ReplyPayload,
  date: GameDate,
  balance: Balance
): GameState {
  const actorId = payload.actorFactionId;
  const targetId = payload.targetFactionId;
  const warKey = `diplomacy.war.${relationKey(actorId, targetId)}`;
  switch (payload.action) {
    case 'alliance': {
      let next = addTreaty(
        state,
        'alliance',
        actorId,
        targetId,
        balance.diplomacy.allianceMonths,
        date
      );
      next = changeRelation(next, actorId, targetId, 10);
      const flags = { ...next.flags };
      delete flags[warKey];
      return { ...next, flags };
    }
    case 'truce': {
      let next = addTreaty(state, 'truce', actorId, targetId, balance.diplomacy.truceMonths, date);
      next = changeRelation(next, actorId, targetId, 5);
      const flags = { ...next.flags };
      delete flags[warKey];
      return { ...next, flags };
    }
    case 'marriage': {
      let next = addTreaty(
        state,
        'marriage',
        actorId,
        targetId,
        balance.diplomacy.marriageMonths,
        date
      );
      next = changeRelation(next, actorId, targetId, 20);
      const flags = { ...next.flags };
      delete flags[warKey];
      return { ...next, flags };
    }
    case 'vassal': {
      let next = addTreaty(
        state,
        'vassal',
        targetId,
        actorId,
        balance.diplomacy.vassalMonths,
        date
      );
      next = changeRelation(next, actorId, targetId, 10);
      const flags = { ...next.flags };
      delete flags[warKey];
      next = { ...next, flags };
      const actor = next.factions[actorId];
      const target = next.factions[targetId];
      if (actor !== undefined && target !== undefined) {
        next = {
          ...next,
          factions: {
            ...next.factions,
            [actorId]: { ...actor, prestige: Math.min(100, actor.prestige + 10) },
            [targetId]: { ...target, prestige: Math.max(0, target.prestige - 10) }
          }
        };
      }
      return next;
    }
    case 'persuade':
      return annexFaction(state, actorId, targetId);
    case 'borrow': {
      const actorSeat = diplomaticSeat(state, actorId);
      const targetSeat = diplomaticSeat(state, targetId);
      if (actorSeat === null || targetSeat === null) {
        return state;
      }
      let next = {
        ...state,
        cities: {
          ...state.cities,
          [actorSeat.id]: {
            ...state.cities[actorSeat.id],
            garrison: state.cities[actorSeat.id].garrison + balance.diplomacy.borrowTroops
          },
          [targetSeat.id]: {
            ...state.cities[targetSeat.id],
            garrison: Math.max(
              0,
              state.cities[targetSeat.id].garrison - balance.diplomacy.borrowTroops
            )
          }
        }
      };
      next = changeRelation(next, actorId, targetId, -5);
      return next;
    }
    default:
      return state;
  }
}
