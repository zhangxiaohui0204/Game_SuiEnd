/**
 * 继承与君主寿命（P2-12）：每年 1 月病故判定、立储、继承流程。
 * 君主死亡后仅在无合法继承人时进入“势力分裂”失败态；正常继承保持势力与条约。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { fork, nextFloat } from './rng';
import type { CommandResult, DomainEvent, Faction, GameDate, GameState, Officer } from './types';

type SuccessionConfig = Balance['succession'];
type Failure = { ok: false; code: 'E_INVALID_TARGET' | 'E_PREREQUISITE'; message: string };

function fail(code: Failure['code'], message: string): Failure {
  return { ok: false, code, message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ageOf(officer: Officer, date: GameDate): number {
  return date.year - officer.birthYear;
}

/** 年龄概率：≤45 为 0；46–60 每岁 0.3%；61+ 每岁 1%。 */
export function deathChance(age: number, config: SuccessionConfig): number {
  if (age <= config.ageThreshold) {
    return 0;
  }
  const rate = age <= config.middleAgeMax ? config.middleRate : config.oldRate;
  return clamp((age - config.ageThreshold) * rate, 0, 1);
}

export function isFactionSplit(state: GameState, factionId: string): boolean {
  return state.flags[`succession.split.${factionId}`] !== undefined;
}

export function eligibleHeirs(
  state: GameState,
  factionId: string,
  config: SuccessionConfig,
  date: GameDate = state.date
): Officer[] {
  const faction = state.factions[factionId];
  if (faction === undefined) {
    return [];
  }
  return Object.values(state.officers)
    .filter(
      (officer) =>
        officer.alive &&
        officer.factionId === factionId &&
        officer.id !== faction.rulerId &&
        officer.bloodline === true &&
        ageOf(officer, date) >= config.minHeirAge
    )
    .sort((a, b) => {
      const ruler = state.officers[faction.rulerId];
      const affinityA = ruler === undefined ? 0 : Math.abs(a.affinity - ruler.affinity);
      const affinityB = ruler === undefined ? 0 : Math.abs(b.affinity - ruler.affinity);
      if (affinityA !== affinityB) {
        return affinityA - affinityB;
      }
      const abilityA = a.stats.lead + a.stats.politics;
      const abilityB = b.stats.lead + b.stats.politics;
      if (abilityA !== abilityB) {
        return abilityB - abilityA;
      }
      return a.id.localeCompare(b.id);
    });
}

export function autoHeirId(
  state: GameState,
  factionId: string,
  config: SuccessionConfig,
  date: GameDate = state.date
): string | null {
  return eligibleHeirs(state, factionId, config, date)[0]?.id ?? null;
}

export function planSetHeir(
  state: GameState,
  actorFactionId: string,
  officerId: string | null,
  config: SuccessionConfig,
  date: GameDate = state.date
): { ok: true; state: GameState } | Failure {
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_INVALID_TARGET', '势力不存在');
  }
  if (officerId === null) {
    return {
      ok: true,
      state: {
        ...state,
        factions: { ...state.factions, [actorFactionId]: { ...faction, heirId: null } }
      }
    };
  }
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive || officer.factionId !== actorFactionId) {
    return fail('E_INVALID_TARGET', '储君必须是本势力存活武将');
  }
  if (faction.rulerId === officerId) {
    return fail('E_PREREQUISITE', '君主不能立自己为储君');
  }
  if (officer.bloodline !== true) {
    return fail('E_PREREQUISITE', '储君必须具有血缘标记');
  }
  if (ageOf(officer, date) < config.minHeirAge) {
    return fail('E_PREREQUISITE', `储君至少 ${config.minHeirAge} 岁`);
  }
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [actorFactionId]: { ...faction, heirId: officer.id }
      }
    }
  };
}

export function executeSetHeir(
  state: GameState,
  actorFactionId: string,
  officerId: string | null,
  config: SuccessionConfig
): CommandResult {
  const plan = planSetHeir(state, actorFactionId, officerId, config);
  if (!plan.ok) {
    return plan;
  }
  return {
    ok: true,
    state: {
      ...plan.state,
      log: appendLog(
        plan.state,
        officerId === null ? '撤销储君' : `立${state.officers[officerId]?.name ?? officerId}为储君`,
        state.date
      )
    },
    events: []
  };
}

function clearOffice(state: GameState, officerId: string): GameState {
  const career = state.personnel.officers[officerId];
  if (career === undefined || career.officeId === null) {
    return state;
  }
  return {
    ...state,
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        [officerId]: { ...career, officeId: null }
      }
    }
  };
}

function clearGovernor(state: GameState, officerId: string): GameState {
  let changed = false;
  const cities = { ...state.cities };
  for (const city of Object.values(cities)) {
    if (city.governorId === officerId) {
      cities[city.id] = { ...city, governorId: null };
      changed = true;
    }
  }
  return changed ? { ...state, cities } : state;
}

function removeFromArmies(
  state: GameState,
  officerId: string,
  replacementId: string | null
): GameState {
  const armies = { ...state.armies };
  let changed = false;
  for (const army of Object.values(armies)) {
    if (army.leaderId === officerId) {
      if (replacementId === null) {
        delete armies[army.id];
      } else {
        armies[army.id] = { ...army, leaderId: replacementId };
      }
      changed = true;
      continue;
    }
    if (army.deputyIds.includes(officerId)) {
      armies[army.id] = {
        ...army,
        deputyIds: army.deputyIds.filter((id) => id !== officerId)
      };
      changed = true;
    }
  }
  return changed ? { ...state, armies } : state;
}

function splitFaction(
  state: GameState,
  faction: Faction,
  oldRuler: Officer,
  date: GameDate
): { state: GameState; events: DomainEvent[] } {
  let next = clearOffice(state, oldRuler.id);
  next = clearGovernor(next, oldRuler.id);
  next = removeFromArmies(next, oldRuler.id, null);
  next = {
    ...next,
    flags: { ...next.flags, [`succession.split.${faction.id}`]: date.year },
    officers: {
      ...next.officers,
      [oldRuler.id]: { ...oldRuler, alive: false, cityId: null }
    },
    log: appendLog(next, `${oldRuler.name}病故，${faction.name}无合法继承人，势力分裂`, date)
  };
  return {
    state: next,
    events: [{ type: 'faction.split', factionId: faction.id }]
  };
}

export function resolveRulerDeath(
  state: GameState,
  factionId: string,
  config: SuccessionConfig,
  date: GameDate
): { state: GameState; events: DomainEvent[] } {
  const faction = state.factions[factionId];
  if (faction === undefined) {
    return { state, events: [] };
  }
  const oldRuler = state.officers[faction.rulerId];
  if (oldRuler === undefined || !oldRuler.alive) {
    return { state, events: [] };
  }
  const events: DomainEvent[] = [
    {
      type: 'ruler.died',
      factionId,
      officerId: oldRuler.id,
      age: ageOf(oldRuler, date)
    }
  ];

  let heirId = faction.heirId ?? null;
  if (heirId !== null) {
    const candidate = state.officers[heirId];
    if (
      candidate === undefined ||
      !candidate.alive ||
      candidate.factionId !== factionId ||
      candidate.id === oldRuler.id ||
      candidate.bloodline !== true ||
      ageOf(candidate, date) < config.minHeirAge
    ) {
      heirId = null;
    }
  }
  if (heirId === null && factionId !== state.playerFactionId) {
    heirId = autoHeirId(state, factionId, config, date);
  }

  if (heirId === null) {
    const split = splitFaction(state, faction, oldRuler, date);
    return { state: split.state, events: [...events, ...split.events] };
  }

  const heir = state.officers[heirId];
  if (heir === undefined) {
    const split = splitFaction(state, faction, oldRuler, date);
    return { state: split.state, events: [...events, ...split.events] };
  }

  const charmCorrection = clamp(
    Math.round((heir.stats.charm - oldRuler.stats.charm) / config.charmCorrectionDivisor),
    -config.charmCorrectionMax,
    config.charmCorrectionMax
  );
  const loyaltyDelta = -config.loyaltyLoss + charmCorrection;

  let next: GameState = {
    ...state,
    officers: {
      ...state.officers,
      [oldRuler.id]: { ...oldRuler, alive: false, factionId: null, cityId: null }
    },
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        rulerId: heir.id,
        heirId: null,
        prestige: Math.max(0, faction.prestige - config.prestigeLoss)
      }
    }
  };
  next = clearOffice(next, oldRuler.id);
  next = clearGovernor(next, oldRuler.id);
  next = removeFromArmies(next, oldRuler.id, heir.id);
  next = clearOffice(next, heir.id);

  const officers = { ...next.officers };
  for (const officer of Object.values(officers)) {
    if (officer.factionId !== factionId || !officer.alive) {
      continue;
    }
    officers[officer.id] = {
      ...officer,
      loyalty: officer.id === heir.id ? 100 : clamp(officer.loyalty + loyaltyDelta, 0, 100)
    };
  }
  next = {
    ...next,
    officers,
    log: appendLog(
      next,
      `${oldRuler.name}病故，${heir.name}即位；声望 -${config.prestigeLoss}，忠诚 ${loyaltyDelta >= 0 ? '+' : ''}${loyaltyDelta}`,
      date
    )
  };
  events.push({
    type: 'ruler.succeeded',
    factionId,
    oldRulerId: oldRuler.id,
    newRulerId: heir.id
  });
  return { state: next, events };
}

/** 每年 1 月按年龄判定病故；固定 seed 下同一势力/年份结果可复现。 */
export function successionTick(
  state: GameState,
  balance: Balance,
  date: GameDate = state.date
): { state: GameState; events: DomainEvent[] } {
  if (date.month !== 1) {
    return { state, events: [] };
  }
  let current = state;
  const events: DomainEvent[] = [];
  for (const factionId of Object.keys(current.factions).sort()) {
    if (isFactionSplit(current, factionId)) {
      continue;
    }
    if (!Object.values(current.cities).some((city) => city.factionId === factionId)) {
      continue;
    }
    const faction = current.factions[factionId];
    const ruler = current.officers[faction.rulerId];
    if (ruler === undefined || !ruler.alive) {
      continue;
    }
    const chance = deathChance(ageOf(ruler, date), balance.succession);
    if (chance <= 0) {
      continue;
    }
    const forked = fork(current.rng, `succession.death.${factionId}.${date.year}`);
    const [roll, advanced] = nextFloat(forked);
    current = { ...current, rng: advanced };
    if (roll >= chance) {
      continue;
    }
    const result = resolveRulerDeath(current, factionId, balance.succession, date);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}
