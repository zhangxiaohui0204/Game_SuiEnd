/**
 * 人事命令（P2-01）：招募、赏赐、俘虏处理。
 * 校验与执行共用 plan 函数；成功才替换状态，失败不改状态。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { modifiersOf } from './modifiers';
import { heldPostOf, officeHolderOf, postLabel } from './offices';
import { affinityGap, careerOf, monthStamp, rollFork } from './personnel';
import type { Captive, City, CommandResult, ErrorCode, GameState, Officer, PostRef } from './types';

type Failure = { ok: false; code: ErrorCode; message: string };

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function affinityFit(officer: Officer, ruler: Officer, balance: Balance): number {
  return 1 - affinityGap(officer.affinity, ruler.affinity) / balance.loyalty.affinityGapMax;
}

function joinedLoyalty(fit: number): number {
  return clamp(Math.round(45 + fit * 15), 40, 60);
}

export function recruitChance(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  gold: number,
  balance: Balance
): number | null {
  const officer = state.officers[officerId];
  const faction = state.factions[actorFactionId];
  if (officer === undefined || faction === undefined) {
    return null;
  }
  const ruler = state.officers[faction.rulerId];
  if (ruler === undefined) {
    return null;
  }
  const fit = affinityFit(officer, ruler, balance);
  const raw =
    balance.personnel.recruit.baseChance +
    (ruler.stats.charm / 100) * balance.personnel.recruit.charmWeight +
    (faction.prestige / 100) * balance.personnel.recruit.prestigeWeight +
    (gold / balance.personnel.recruit.maxGold) * balance.personnel.recruit.goldWeight +
    fit * balance.personnel.recruit.affinityWeight +
    // 政策 recruitChance（科举取士 / 兴学）：直接加到成功率上，未接政策时为 0。
    modifiersOf(state, actorFactionId, balance).recruitChance;
  return clamp(raw, balance.personnel.recruit.successMin, balance.personnel.recruit.successMax);
}

interface RecruitPlan {
  ok: true;
  officer: Officer;
  city: City;
  chance: number;
}

export function planRecruit(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): RecruitPlan | Failure {
  const officer = state.officers[request.officerId];
  if (
    officer === undefined ||
    !officer.alive ||
    officer.factionId !== null ||
    officer.cityId === null
  ) {
    return fail('E_INVALID_TARGET', '目标不是可招募的在野武将');
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officer.id)) {
    return fail('E_PREREQUISITE', '俘虏不能直接招募，需先招降');
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (
    !Number.isInteger(request.gold) ||
    request.gold < balance.personnel.recruit.minGold ||
    request.gold > balance.personnel.recruit.maxGold
  ) {
    return fail('E_NO_RESOURCE', '礼金不在允许范围内');
  }
  if (city.gold < request.gold) {
    return fail('E_NO_RESOURCE', `${city.name}金不足`);
  }
  if (state.flags[`personnel.attempt.${request.officerId}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已尝试招募该武将');
  }
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_INVALID_TARGET', '势力不存在');
  }
  const fame = Math.max(...Object.values(officer.stats));
  if (
    fame >= balance.personnel.recruit.fameThreshold &&
    faction.prestige < balance.personnel.recruit.prestigeGate
  ) {
    return fail('E_PREREQUISITE', `${officer.name}名望过高，当前声望不足`);
  }
  const chance = recruitChance(state, actorFactionId, request.officerId, request.gold, balance);
  if (chance === null) {
    return fail('E_INVALID_TARGET', '缺少君主或势力');
  }
  return { ok: true, officer, city, chance };
}

export function recruit(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): CommandResult {
  const plan = planRecruit(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, chance } = plan;
  const faction = state.factions[actorFactionId];
  const ruler = faction === undefined ? undefined : state.officers[faction.rulerId];
  if (faction === undefined || ruler === undefined) {
    return fail('E_INVALID_TARGET', '缺少君主或势力');
  }
  const [roll, rng] = rollFork(state.rng, `personnel.recruit.${officer.id}`);
  const success = roll < chance;
  const loyalty = joinedLoyalty(affinityFit(officer, ruler, balance));
  const officers = success
    ? {
        ...state.officers,
        [officer.id]: {
          ...officer,
          factionId: actorFactionId,
          cityId: city.id,
          loyalty
        }
      }
    : state.officers;

  return {
    ok: true,
    state: {
      ...state,
      rng,
      officers,
      personnel: success
        ? {
            ...state.personnel,
            officers: {
              ...state.personnel.officers,
              [officer.id]: { ...careerOf(state, officer.id), officeId: null }
            }
          }
        : state.personnel,
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - request.gold }
      },
      flags: {
        ...state.flags,
        [`personnel.attempt.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(
        state,
        success
          ? `${officer.name}应募加入${faction.name}`
          : `${officer.name}拒绝${faction.name}的招募`,
        state.date
      )
    },
    events: success
      ? [{ type: 'officer.recruited', officerId: officer.id, factionId: actorFactionId }]
      : []
  };
}

interface RewardPlan {
  ok: true;
  officer: Officer;
  city: City;
  gain: number;
}

export function planReward(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string },
  balance: Balance
): RewardPlan | Failure {
  const officer = state.officers[request.officerId];
  if (officer === undefined || !officer.alive || officer.factionId !== actorFactionId) {
    return fail('E_INVALID_TARGET', '目标不是本势力存活武将');
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officer.id)) {
    return fail('E_PREREQUISITE', '俘虏不能直接赏赐');
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (city.gold < balance.personnel.reward.goldCost) {
    return fail('E_NO_RESOURCE', `${city.name}金不足`);
  }
  if (state.flags[`personnel.rewarded.${officer.id}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已赏赐该武将');
  }
  const gain = Math.max(
    balance.personnel.reward.minGain,
    balance.personnel.reward.baseGain -
      careerOf(state, officer.id).rewardCount * balance.personnel.reward.decayPerUse
  );
  return { ok: true, officer, city, gain };
}

export function reward(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string },
  balance: Balance
): CommandResult {
  const plan = planReward(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, gain } = plan;
  const career = careerOf(state, officer.id);
  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: { ...officer, loyalty: Math.min(100, officer.loyalty + gain) }
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - balance.personnel.reward.goldCost }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...career, rewardCount: career.rewardCount + 1 }
        }
      },
      flags: {
        ...state.flags,
        [`personnel.rewarded.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(state, `${officer.name}受赏，忠诚 +${gain}`, state.date)
    },
    events: []
  };
}

/**
 * 登记俘虏：清空势力、移到扣留城、清掉太守位。
 * 只做状态变更，不做概率判定；战后俘获概率属于 P2-04。
 */
export function takeCaptive(
  state: GameState,
  officerId: string,
  holderFactionId: string,
  cityId: string,
  originalFactionId?: string | null
): GameState {
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive) {
    throw new Error(`俘虏目标不存在或已死亡：${officerId}`);
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officerId)) {
    throw new Error(`武将已经是俘虏：${officerId}`);
  }
  if (state.factions[holderFactionId] === undefined) {
    throw new Error(`扣留势力不存在：${holderFactionId}`);
  }
  if (state.cities[cityId] === undefined) {
    throw new Error(`俘虏所在城不存在：${cityId}`);
  }
  for (const faction of Object.values(state.factions)) {
    if (faction.rulerId === officerId) {
      throw new Error(`君主不能成为俘虏：${officerId}`);
    }
  }
  for (const army of Object.values(state.armies)) {
    if (army.leaderId === officerId || army.deputyIds.includes(officerId)) {
      throw new Error(`军团任职武将不能直接成为俘虏：${officerId}`);
    }
  }

  const cities = Object.fromEntries(
    Object.entries(state.cities).map(([id, city]) => [
      id,
      city.governorId === officerId ? { ...city, governorId: null } : city
    ])
  );
  const captive: Captive = {
    officerId,
    holderFactionId,
    cityId,
    originalFactionId: originalFactionId === undefined ? officer.factionId : originalFactionId,
    capturedAt: { ...state.date }
  };

  return {
    ...state,
    cities,
    officers: {
      ...state.officers,
      [officerId]: { ...officer, factionId: null, cityId }
    },
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        [officerId]: { ...careerOf(state, officerId), officeId: null }
      },
      captives: [...state.personnel.captives, captive]
    }
  };
}

function findCaptive(
  state: GameState,
  actorFactionId: string,
  officerId: string
): { ok: true; captive: Captive; officer: Officer } | Failure {
  const captive = state.personnel.captives.find((item) => item.officerId === officerId);
  if (captive === undefined) {
    return fail('E_INVALID_TARGET', '俘虏不存在');
  }
  if (captive.holderFactionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '该俘虏不由当前势力扣留');
  }
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive) {
    return fail('E_INVALID_TARGET', '俘虏武将状态非法');
  }
  return { ok: true, captive, officer };
}

export function planPersuade(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): { ok: true; captive: Captive; officer: Officer; city: City; chance: number } | Failure {
  const found = findCaptive(state, actorFactionId, request.officerId);
  if (!found.ok) {
    return found;
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '付款城池不属于当前势力');
  }
  if (
    !Number.isInteger(request.gold) ||
    request.gold < balance.personnel.persuade.minGold ||
    request.gold > balance.personnel.persuade.maxGold ||
    city.gold < request.gold
  ) {
    return fail('E_NO_RESOURCE', '礼金不足或越界');
  }
  if (state.flags[`personnel.persuaded.${request.officerId}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已尝试招降该俘虏');
  }
  const faction = state.factions[actorFactionId];
  const ruler = faction === undefined ? undefined : state.officers[faction.rulerId];
  if (ruler === undefined) {
    return fail('E_INVALID_TARGET', '缺少君主');
  }
  const fit = affinityFit(found.officer, ruler, balance);
  const chance = clamp(
    balance.personnel.persuade.baseChance +
      ((100 - found.officer.loyalty) / 100) * balance.personnel.persuade.loyaltyWeight +
      fit * balance.personnel.persuade.affinityWeight +
      (request.gold / balance.personnel.persuade.maxGold) * balance.personnel.persuade.goldWeight,
    balance.personnel.persuade.successMin,
    balance.personnel.persuade.successMax
  );
  return { ok: true, captive: found.captive, officer: found.officer, city, chance };
}

export function persuade(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): CommandResult {
  const plan = planPersuade(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, chance } = plan;
  const faction = state.factions[actorFactionId];
  const ruler = faction === undefined ? undefined : state.officers[faction.rulerId];
  if (faction === undefined || ruler === undefined) {
    return fail('E_INVALID_TARGET', '缺少君主或势力');
  }
  const [roll, rng] = rollFork(state.rng, `personnel.persuade.${officer.id}`);
  const success = roll < chance;
  const nextCaptives = success
    ? state.personnel.captives.filter((item) => item.officerId !== officer.id)
    : state.personnel.captives;

  return {
    ok: true,
    state: {
      ...state,
      rng,
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - request.gold }
      },
      officers: {
        ...state.officers,
        [officer.id]: success
          ? {
              ...officer,
              factionId: actorFactionId,
              cityId: city.id,
              loyalty: joinedLoyalty(affinityFit(officer, ruler, balance))
            }
          : {
              ...officer,
              loyalty: Math.max(0, officer.loyalty - balance.loyalty.persuadeFailLoyalty)
            }
      },
      personnel: {
        ...state.personnel,
        officers: success
          ? {
              ...state.personnel.officers,
              [officer.id]: { ...careerOf(state, officer.id), officeId: null }
            }
          : state.personnel.officers,
        captives: nextCaptives
      },
      flags: {
        ...state.flags,
        [`personnel.persuaded.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(
        state,
        success ? `${officer.name}归降${faction.name}` : `${officer.name}拒绝招降`,
        state.date
      )
    },
    events: success
      ? [{ type: 'officer.recruited', officerId: officer.id, factionId: actorFactionId }]
      : []
  };
}

export function planRelease(
  state: GameState,
  actorFactionId: string,
  officerId: string
): { ok: true; captive: Captive; officer: Officer } | Failure {
  return findCaptive(state, actorFactionId, officerId);
}

export function release(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  balance: Balance
): CommandResult {
  const plan = planRelease(state, actorFactionId, officerId);
  if (!plan.ok) {
    return plan;
  }
  const { captive, officer } = plan;
  const original = captive.originalFactionId;
  const originalCities =
    original === null
      ? []
      : Object.values(state.cities)
          .filter((city) => city.factionId === original)
          .sort((a, b) => a.id.localeCompare(b.id));
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_INVALID_TARGET', '势力不存在');
  }
  const returnsHome = original !== null && originalCities.length > 0;
  let destination = captive.cityId;
  if (returnsHome) {
    const originalFaction = state.factions[original];
    const rulerCity =
      originalFaction === undefined
        ? null
        : (state.officers[originalFaction.rulerId]?.cityId ?? null);
    destination =
      rulerCity !== null && originalCities.some((city) => city.id === rulerCity)
        ? rulerCity
        : originalCities[0].id;
  }

  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: {
          ...officer,
          factionId: returnsHome ? original : null,
          cityId: destination
        }
      },
      factions: {
        ...state.factions,
        [actorFactionId]: {
          ...faction,
          prestige: Math.min(100, faction.prestige + balance.personnel.releasePrestige)
        }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...careerOf(state, officer.id), officeId: null }
        },
        captives: state.personnel.captives.filter((item) => item.officerId !== officer.id)
      },
      log: appendLog(state, `${officer.name}被释放`, state.date)
    },
    events: [{ type: 'officer.released', officerId: officer.id, factionId: actorFactionId }]
  };
}

export function planExecute(
  state: GameState,
  actorFactionId: string,
  officerId: string
): { ok: true; captive: Captive; officer: Officer } | Failure {
  return findCaptive(state, actorFactionId, officerId);
}

export function executeOfficer(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  balance: Balance
): CommandResult {
  const plan = planExecute(state, actorFactionId, officerId);
  if (!plan.ok) {
    return plan;
  }
  const { officer } = plan;
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_INVALID_TARGET', '势力不存在');
  }
  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: { ...officer, alive: false, factionId: null, cityId: null }
      },
      factions: {
        ...state.factions,
        [actorFactionId]: {
          ...faction,
          prestige: Math.max(0, faction.prestige + balance.personnel.executePrestige)
        }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...careerOf(state, officer.id), officeId: null }
        },
        captives: state.personnel.captives.filter((item) => item.officerId !== officer.id)
      },
      log: appendLog(state, `${officer.name}被处决`, state.date)
    },
    events: [{ type: 'officer.executed', officerId: officer.id, factionId: actorFactionId }]
  };
}

// ---------- P2-02 官职任命与罢免 ----------

interface AppointPlan {
  ok: true;
  officer: Officer;
  post: PostRef;
}

/**
 * 任命校验：武将归属 → 官职存在 → 无在任职务 → 槽位为空 → 驻城/俸禄来源合法。
 * 顺序固定，保证同一非法请求总是返回同一个错误码。
 */
export function planAppoint(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; post: PostRef },
  balance: Balance
): AppointPlan | Failure {
  const officer = state.officers[request.officerId];
  if (officer === undefined || !officer.alive) {
    return fail('E_INVALID_TARGET', '目标武将不存在或已阵亡');
  }
  if (officer.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${officer.name}不属于当前势力`);
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officer.id)) {
    return fail('E_PREREQUISITE', '俘虏不能任命官职');
  }
  if (state.factions[actorFactionId]?.rulerId === officer.id) {
    return fail('E_PREREQUISITE', '君主已居其位，不能另授官职');
  }

  const post = request.post;
  if (post.kind === 'office' && balance.office.central[post.officeId] === undefined) {
    return fail('E_INVALID_TARGET', `未知官职：${post.officeId}`);
  }

  if (heldPostOf(state, officer.id, actorFactionId) !== null) {
    return fail('E_PREREQUISITE', `${officer.name}已有职务，需先罢免`);
  }

  if (post.kind === 'office') {
    if (officer.cityId === null) {
      return fail('E_PREREQUISITE', `${officer.name}不在任何城池，无法发放俸禄`);
    }
    const city = state.cities[officer.cityId];
    if (city === undefined || city.factionId !== actorFactionId) {
      return fail('E_PREREQUISITE', `${officer.name}不在本势力城池`);
    }
    if (officeHolderOf(state, actorFactionId, post.officeId) !== null) {
      return fail('E_SLOT_OCCUPIED', `${balance.office.central[post.officeId].name}已有任职者`);
    }
    return { ok: true, officer, post };
  }

  const city = state.cities[post.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${post.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (city.governorId !== null) {
    return fail('E_SLOT_OCCUPIED', `${city.name}太守已有任职者`);
  }
  if (officer.cityId !== city.id) {
    return fail('E_PREREQUISITE', `${officer.name}不在${city.name}，无法就任太守`);
  }
  return { ok: true, officer, post };
}

/** 执行任命：中央官职写 career.officeId，太守写 city.governorId。 */
export function appoint(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; post: PostRef },
  balance: Balance
): CommandResult {
  const plan = planAppoint(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, post } = plan;

  let next: GameState;
  if (post.kind === 'office') {
    const career = careerOf(state, officer.id);
    next = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...career, officeId: post.officeId }
        }
      }
    };
  } else {
    next = {
      ...state,
      cities: {
        ...state.cities,
        [post.cityId]: { ...state.cities[post.cityId], governorId: officer.id }
      }
    };
  }

  return {
    ok: true,
    state: {
      ...next,
      log: appendLog(next, `${officer.name}被任命为${postLabel(post, state, balance)}`, state.date)
    },
    events: [{ type: 'officer.appointed', officerId: officer.id, factionId: actorFactionId, post }]
  };
}

interface DismissPlan {
  ok: true;
  officer: Officer;
  post: PostRef;
}

/** 罢免校验：武将归属 → 是否存在可罢免的职务。 */
export function planDismiss(
  state: GameState,
  actorFactionId: string,
  officerId: string
): DismissPlan | Failure {
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive) {
    return fail('E_INVALID_TARGET', '目标武将不存在或已阵亡');
  }
  if (officer.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${officer.name}不属于当前势力`);
  }
  const post = heldPostOf(state, officerId, actorFactionId);
  if (post === null) {
    return fail('E_PREREQUISITE', `${officer.name}没有可罢免的职务`);
  }
  return { ok: true, officer, post };
}

/** 执行罢免：清空对应槽位，不改变武将所在城。 */
export function dismiss(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  balance: Balance
): CommandResult {
  const plan = planDismiss(state, actorFactionId, officerId);
  if (!plan.ok) {
    return plan;
  }
  const { officer, post } = plan;

  let next: GameState;
  if (post.kind === 'office') {
    const career = careerOf(state, officer.id);
    next = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...career, officeId: null }
        }
      }
    };
  } else {
    next = {
      ...state,
      cities: {
        ...state.cities,
        [post.cityId]: { ...state.cities[post.cityId], governorId: null }
      }
    };
  }

  return {
    ok: true,
    state: {
      ...next,
      log: appendLog(next, `${officer.name}被罢免${postLabel(post, state, balance)}`, state.date)
    },
    events: [{ type: 'officer.dismissed', officerId: officer.id, factionId: actorFactionId, post }]
  };
}
