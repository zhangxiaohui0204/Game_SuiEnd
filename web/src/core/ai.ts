/**
 * 势力 AI 骨架（P2-08a）：确定性国策/运营/军事命令生成。
 * 只通过 can/execute 发命令，不直接改 GameState；预算按评估/命令次数而非墙钟。
 */
import type { Balance } from '../data/schemas';
import { scaleTroops, troopTotal } from './battle';
import { observeAnchors } from './history';
import { estimateBattle } from './military';
import { garrisonEstimate, intelLevel } from './intel';
import type {
  Army,
  City,
  Command,
  CommandContext,
  CommandResult,
  DevelopAction,
  DomainEvent,
  GameState,
  Officer
} from './types';

export const AI_ENABLED_FLAG = 'settings.ai.enabled';

type AiProfile = Balance['ai']['defaultProfile'];
type AiConfig = Balance['ai'];

type Availability = { ok: true } | { ok: false; code: string; message: string };

export interface AiDeps {
  can: (state: GameState, command: Command, ctx: CommandContext) => Availability;
  execute: (state: GameState, command: Command, ctx: CommandContext) => CommandResult;
}

export interface AiCommandRecord {
  factionId: string;
  command: Command;
}

export interface AiFactionReport {
  evaluations: number;
  commands: number;
}

export interface AiRunResult {
  state: GameState;
  events: DomainEvent[];
  commands: AiCommandRecord[];
  reports: Record<string, AiFactionReport>;
}

function profileOf(config: AiConfig, factionId: string): AiProfile {
  return config.factions[factionId] ?? config.defaultProfile;
}

function factionCities(state: GameState, factionId: string): City[] {
  return Object.values(state.cities)
    .filter((city) => city.factionId === factionId)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function isFrontlineCity(state: GameState, factionId: string, city: City): boolean {
  return city.adjacent.some((cityId) => {
    const adjacent = state.cities[cityId];
    return adjacent !== undefined && adjacent.factionId !== factionId;
  });
}

/** BFS 最近友方边境城；用于把驻在腹地的军团调往可进攻方向。 */
function nearestFrontlineCity(
  state: GameState,
  factionId: string,
  fromCityId: string
): City | undefined {
  const start = state.cities[fromCityId];
  if (start === undefined) {
    return undefined;
  }
  const queue: string[] = [fromCityId];
  const visited = new Set<string>([fromCityId]);
  while (queue.length > 0) {
    const cityId = queue.shift();
    if (cityId === undefined) {
      break;
    }
    const city = state.cities[cityId];
    if (city === undefined) {
      continue;
    }
    if (
      city.id !== fromCityId &&
      city.factionId === factionId &&
      isFrontlineCity(state, factionId, city)
    ) {
      return city;
    }
    for (const nextId of [...city.adjacent].sort()) {
      if (visited.has(nextId)) {
        continue;
      }
      const next = state.cities[nextId];
      if (next === undefined || next.factionId !== factionId) {
        continue;
      }
      visited.add(nextId);
      queue.push(nextId);
    }
  }
  return undefined;
}

function factionArmies(state: GameState, factionId: string): Army[] {
  return Object.values(state.armies)
    .filter((army) => army.factionId === factionId)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function officersInCity(state: GameState, factionId: string, cityId: string): Officer[] {
  return Object.values(state.officers)
    .filter(
      (officer) => officer.alive && officer.factionId === factionId && officer.cityId === cityId
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

function inArmy(state: GameState, officerId: string): boolean {
  return Object.values(state.armies).some(
    (army) => army.leaderId === officerId || army.deputyIds.includes(officerId)
  );
}

function bestBy<T>(items: T[], score: (item: T) => number): T | undefined {
  return [...items].sort((a, b) => {
    const delta = score(b) - score(a);
    if (delta !== 0) {
      return delta;
    }
    return JSON.stringify(a).localeCompare(JSON.stringify(b));
  })[0];
}

function armyTroops(city: City, profile: AiProfile): Army['troops'] | null {
  const available = city.garrison - profile.minGarrison;
  // 出征必须形成合力：旧 40%–55% 会把大部分守军留在城里，导致攻方永远少于守方。
  const total = Math.floor(available);
  if (total < 100) {
    return null;
  }
  const infantry = Math.floor(total * 0.6);
  const cavalry = Math.floor(total * 0.2);
  return {
    infantry,
    cavalry,
    archer: total - infantry - cavalry,
    navy: 0
  };
}

function preferredAction(profile: AiProfile, balance: Balance): DevelopAction[] {
  return profile.develop.filter(
    (action): action is DevelopAction =>
      balance.cityAction.actions[action as DevelopAction] !== undefined
  );
}

export interface AiAssessment {
  factionId: string;
  cityCount: number;
  totalGold: number;
  totalFood: number;
  armyTroops: number;
  threat: number;
  targetCityId: string | null;
}

/** 只读战略评估：资源、兵力、邻敌威胁与最弱邻城；供 AI 决策/测试。 */
export function assessFaction(
  state: GameState,
  factionId: string,
  balance?: Balance
): AiAssessment {
  const cities = factionCities(state, factionId);
  const armies = factionArmies(state, factionId);
  const enemyAdjacent = new Map<string, City>();
  const bandConfig = balance?.intel ?? { borderBandLow: 20000, borderBandHigh: 50000 };
  let threat = 0;
  for (const city of cities) {
    for (const adjacentId of city.adjacent) {
      const adjacent = state.cities[adjacentId];
      if (adjacent === undefined || adjacent.factionId === factionId) {
        continue;
      }
      if (intelLevel(state, factionId, adjacent.factionId) === 0) {
        continue;
      }
      enemyAdjacent.set(adjacent.id, adjacent);
      threat += garrisonEstimate(adjacent.garrison, bandConfig);
    }
  }
  const target = [...enemyAdjacent.values()].sort((a, b) => {
    const aLevel = intelLevel(state, factionId, a.factionId);
    const bLevel = intelLevel(state, factionId, b.factionId);
    const aScore = garrisonEstimate(a.garrison, bandConfig) + (aLevel >= 2 ? a.defense * 20 : 0);
    const bScore = garrisonEstimate(b.garrison, bandConfig) + (bLevel >= 2 ? b.defense * 20 : 0);
    const delta = aScore - bScore;
    return delta !== 0 ? delta : a.id.localeCompare(b.id);
  })[0];
  return {
    factionId,
    cityCount: cities.length,
    totalGold: cities.reduce((sum, city) => sum + city.gold, 0),
    totalFood: cities.reduce((sum, city) => sum + city.food, 0),
    armyTroops: armies.reduce((sum, army) => sum + troopTotal(army.troops), 0),
    threat,
    targetCityId: target?.id ?? null
  };
}

/** 当前城池最多的势力；用于让弱势 AI 优先合攻领先者。 */
function leadingFactionId(state: GameState, factionId: string): string | null {
  const counts = new Map<string, number>();
  for (const city of Object.values(state.cities)) {
    counts.set(city.factionId, (counts.get(city.factionId) ?? 0) + 1);
  }
  let leader: string | null = null;
  let max = 0;
  for (const [id, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (id !== factionId && count > max) {
      leader = id;
      max = count;
    }
  }
  return leader;
}

function weakestAdjacentEnemy(
  state: GameState,
  factionId: string,
  army: Army,
  weights: Record<string, number>,
  grudge: Record<string, number>,
  balance: Balance
): City | undefined {
  const origin = state.cities[army.fromCityId];
  if (origin === undefined) {
    return undefined;
  }
  const candidates = Object.values(state.cities).filter(
    (city) => city.factionId !== factionId && origin.adjacent.includes(city.id)
  );
  const anchored = candidates.filter(
    (city) => (weights[city.id] ?? 0) + (grudge[city.id] ?? 0) > 0
  );
  const leader = leadingFactionId(state, factionId);
  const leaderCandidates =
    leader === null ? [] : candidates.filter((city) => city.factionId === leader);
  const pool =
    anchored.length > 0 ? anchored : leaderCandidates.length > 0 ? leaderCandidates : candidates;
  return pool.sort((a, b) => {
    const aAnchor = (weights[a.id] ?? 0) + (grudge[a.id] ?? 0);
    const bAnchor = (weights[b.id] ?? 0) + (grudge[b.id] ?? 0);
    if (aAnchor !== bAnchor) {
      return bAnchor - aAnchor;
    }
    const aLevel = intelLevel(state, factionId, a.factionId);
    const bLevel = intelLevel(state, factionId, b.factionId);
    const aScore = garrisonEstimate(a.garrison, balance.intel) + (aLevel >= 2 ? a.defense * 20 : 0);
    const bScore = garrisonEstimate(b.garrison, balance.intel) + (bLevel >= 2 ? b.defense * 20 : 0);
    const delta = aScore - bScore;
    return delta !== 0 ? delta : a.id.localeCompare(b.id);
  })[0];
}

interface FactionBudget {
  evaluations: number;
  commands: number;
  maxEvaluations: number;
  maxCommands: number;
}

function runFaction(
  state: GameState,
  balance: Balance,
  config: AiConfig,
  factionId: string,
  deps: AiDeps
): {
  state: GameState;
  events: DomainEvent[];
  commands: AiCommandRecord[];
  report: AiFactionReport;
} {
  const profile = profileOf(config, factionId);
  const budget: FactionBudget = {
    evaluations: 0,
    commands: 0,
    maxEvaluations: config.budget.maxEvaluations,
    maxCommands: config.budget.maxCommands
  };
  let current = state;
  const observed = observeAnchors(current, factionId, current.date, balance.history);
  current = observed.state;
  const events: DomainEvent[] = [...observed.events];
  const commands: AiCommandRecord[] = [];
  const anchorWeights = observed.weights;
  const grudge = observed.grudge;

  const attempt = (command: Command): boolean => {
    if (budget.evaluations >= budget.maxEvaluations || budget.commands >= budget.maxCommands) {
      return false;
    }
    budget.evaluations += 1;
    const ctx: CommandContext = { actorFactionId: factionId, balance };
    if (!deps.can(current, command, ctx).ok) {
      return false;
    }
    if (budget.commands >= budget.maxCommands) {
      return false;
    }
    const result = deps.execute(current, command, ctx);
    if (!result.ok) {
      return false;
    }
    budget.commands += 1;
    current = result.state;
    commands.push({ factionId, command });
    events.push(...result.events);
    return true;
  };

  // 1. 国策：优先补一个空槽，失败则静默跳过。
  const usedSlots = new Set(
    current.policies.filter((policy) => policy.factionId === factionId).map((policy) => policy.slot)
  );
  const freeSlot = Array.from({ length: balance.policy.slots }, (_, index) => index).find(
    (slot) => !usedSlots.has(slot)
  );
  if (freeSlot !== undefined) {
    attempt({
      type: 'policy.enact',
      policyId: profile.preferredPolicyId,
      slot: freeSlot
    });
  }

  // 2. 运营：每城一名政治最高的可用武将；低驻军优先征兵，再按国策开发。
  for (const city of factionCities(current, factionId)) {
    const candidates = officersInCity(current, factionId, city.id).filter(
      (officer) => !inArmy(current, officer.id)
    );
    const officer = bestBy(candidates, (item) => item.stats.politics);
    const baseActions = preferredAction(profile, balance);
    const needsRecruit =
      city.garrison < profile.minGarrison * 2 &&
      city.food >= balance.cityAction.actions.recruit.foodCost;
    const actions: DevelopAction[] = needsRecruit
      ? ['recruit', ...baseActions.filter((action) => action !== 'recruit')]
      : baseActions;
    for (const action of actions) {
      const command: Command = {
        type: 'city.develop',
        cityId: city.id,
        action,
        ...(officer === undefined ? {} : { officerId: officer.id })
      };
      if (attempt(command)) {
        break;
      }
    }
  }

  // 3. 招募：找本势力城中的在野武将，礼金按 profile 固定。
  outer: for (const city of factionCities(current, factionId)) {
    const candidates = Object.values(current.officers)
      .filter(
        (officer) => officer.alive && officer.factionId === null && officer.cityId === city.id
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const officer of candidates) {
      if (
        attempt({
          type: 'personnel.recruit',
          officerId: officer.id,
          cityId: city.id,
          gold: profile.recruitGold
        })
      ) {
        break outer;
      }
    }
  }

  // 4. 军事：补员、编军、多军团、低士气/断粮撤退、优势出征。
  const maxArmies = profile.maxArmies ?? config.maxArmiesPerFaction ?? 3;
  let armies = factionArmies(current, factionId);
  if (armies.length < maxArmies) {
    const occupiedCities = new Set(
      Object.values(current.armies)
        .filter((army) => army.factionId === factionId)
        .map((army) => army.fromCityId)
    );
    const candidates = factionCities(current, factionId)
      .filter((city) => !occupiedCities.has(city.id) && city.garrison >= profile.minGarrison + 500)
      .sort((a, b) => {
        const aFront = isFrontlineCity(current, factionId, a) ? 1 : 0;
        const bFront = isFrontlineCity(current, factionId, b) ? 1 : 0;
        if (aFront !== bFront) {
          return bFront - aFront;
        }
        const delta = b.garrison - a.garrison;
        return delta !== 0 ? delta : a.id.localeCompare(b.id);
      });
    for (const city of candidates) {
      const troops = armyTroops(city, profile);
      const leader = bestBy(
        officersInCity(current, factionId, city.id).filter(
          (officer) => !inArmy(current, officer.id)
        ),
        (officer) => officer.stats.lead
      );
      if (troops === null || leader === undefined) {
        continue;
      }
      const cap = leader.stats.lead * 100;
      const actualTroops = troopTotal(troops) > cap ? scaleTroops(troops, cap) : troops;
      if (
        attempt({
          type: 'army.create',
          cityId: city.id,
          leaderId: leader.id,
          troops: actualTroops,
          food: Math.min(city.food, Math.max(1000, Math.floor(city.garrison * 0.5)))
        })
      ) {
        armies = factionArmies(current, factionId);
        break;
      }
    }
  }

  for (const snapshot of armies) {
    const army = current.armies[snapshot.id];
    if (army === undefined) {
      continue;
    }
    if (army.stance === 'march' && (army.morale < profile.minMorale || army.food <= 0)) {
      attempt({ type: 'army.retreat', armyId: army.id });
      continue;
    }
    if (
      army.stance === 'defend' &&
      (army.food <= 0 ||
        army.morale < profile.minMorale ||
        troopTotal(army.troops) < Math.max(500, profile.minGarrison * 0.3))
    ) {
      // 残军/断粮军团会长期占用“每城一军团”和 maxArmies 名额，先解散回城再重建。
      attempt({ type: 'army.disband', armyId: army.id });
      continue;
    }
    if (army.stance === 'defend') {
      attempt({
        type: 'army.orders',
        armyId: army.id,
        formation: profile.preferredFormation,
        tactics: [],
        duel: false,
        siegeOnFailure: profile.aggression >= 0.6
      });
      if (profile.aggression >= 0.35) {
        const target = weakestAdjacentEnemy(
          current,
          factionId,
          army,
          anchorWeights,
          grudge,
          balance
        );
        if (target !== undefined) {
          const estimate = estimateBattle(current, army.id, target.id, balance);
          const threshold = profile.attackThreshold ?? 0.6;
          if (estimate !== null && estimate.captureChance >= threshold) {
            attempt({
              type: 'army.march',
              armyId: army.id,
              targetCityId: target.id
            });
          }
        }
        if (current.armies[army.id]?.stance === 'defend') {
          const frontline = nearestFrontlineCity(current, factionId, army.fromCityId);
          if (frontline !== undefined && frontline.id !== army.fromCityId) {
            attempt({
              type: 'army.march',
              armyId: army.id,
              targetCityId: frontline.id
            });
          }
        }
      }
      continue;
    }
    if (army.stance === 'siege' && (army.morale < profile.minMorale || army.food <= 0)) {
      attempt({ type: 'army.retreat', armyId: army.id });
    }
  }

  return {
    state: current,
    events,
    commands,
    report: { evaluations: budget.evaluations, commands: budget.commands }
  };
}

export interface AiRunOptions {
  /** 模拟器用：让玩家势力也交给 AI 操作。 */
  includePlayer?: boolean;
}

/** 依次运行所有非玩家势力；每势力独立预算，顺序固定。 */
export function runAiFactions(
  state: GameState,
  balance: Balance,
  config: AiConfig,
  deps: AiDeps,
  options: AiRunOptions = {}
): AiRunResult {
  let current = state;
  const events: DomainEvent[] = [];
  const commands: AiCommandRecord[] = [];
  const reports: Record<string, AiFactionReport> = {};

  for (const factionId of Object.keys(current.factions).sort()) {
    if (factionId === current.playerFactionId && options.includePlayer !== true) {
      continue;
    }
    if (!Object.values(current.cities).some((city) => city.factionId === factionId)) {
      continue;
    }
    const result = runFaction(current, balance, config, factionId, deps);
    current = result.state;
    events.push(...result.events);
    commands.push(...result.commands);
    reports[factionId] = result.report;
  }

  return { state: current, events, commands, reports };
}
