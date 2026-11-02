import {
  cityGarrisonMix,
  cityGarrisonQuality,
  resolveBattle,
  scaleQuality,
  scaleTroops,
  troopTotal
} from '../battle';
import { troopFoodCost } from '../economy';
import { appendLog } from '../log';
import { modifiersOf } from '../modifiers';
import { takeCaptive } from '../personnelCommands';
import type { Army, BattleReport, City, GameState, Officer } from '../types';
import type { Balance } from '../../data/schemas';
import { addMix, addQuality, normalizeQuality, withoutArmy } from './internal';
import { routeOf } from './route';

export interface MovementResolution {
  state: GameState;
  reports: BattleReport[];
  eliminatedFactionIds: string[];
}

/** 解散校验：只能解散驻守中的己方军团，兵力与粮草会退回出发城池。 */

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

  // 政策 supplyCost（府兵制 -0.05）按比例降低行军月耗；未接政策时为 0，口径不变。
  const supplyModifier = modifiersOf(current, moving.factionId, balance).supplyCost;
  const foodCost = Math.max(
    0,
    Math.round(troopFoodCost(troopTotal(moving.troops)) * (1 + supplyModifier))
  );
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
    defenderFactionName: state.factions[city.factionId]?.name ?? city.factionId,
    // 政策战斗修正（P2-06）：攻方取自己势力的 attack，守方取守城势力的 defense。
    policyAttack: modifiersOf(state, army.factionId, balance).attack,
    policyDefense: modifiersOf(state, city.factionId, balance).defense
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
