/**
 * 状态初始化与不变式校验（P1-01）。
 * 确定性：initGame 不引入任何随机数或时钟，同参数必然得到相同结果。
 */
import {
  ARMY_NUMERIC_CONSTRAINTS,
  CITY_NUMERIC_CONSTRAINTS,
  FACTION_NUMERIC_CONSTRAINTS,
  OFFICER_NUMERIC_CONSTRAINTS,
  checkNumericConstraints
} from '../contracts/numericConstraints';
import { defaultTroopMix } from './battle';
import { manpowerCap } from './economy';
import { relationKey } from './diplomacy';
import type { GameState, Scenario } from './types';
import type { GameData } from '../data/schemas';

/** 深冻结，保证初始状态不可变（Immer 后续从快照派生新状态）。 */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

/**
 * 生成初始 GameState：实体按 id 建立索引，军事/政策/条约/事件/关系等从空起步。
 * 数据必须先经 loader 的 schema 与交叉校验（validateGameData）。
 */
export function initGame(data: GameData, scenario: Scenario, seed: number): GameState {
  const factions = Object.fromEntries(
    data.factions.map((faction) => [
      faction.id,
      {
        ...faction,
        horses: data.balance.factionTraits?.[faction.id]?.initialHorses ?? 0
      }
    ])
  );
  const cities = Object.fromEntries(
    data.cities.map((city) => [
      city.id,
      {
        ...city,
        garrisonMix: defaultTroopMix(city.garrison, city.terrain, data.balance, 'initial'),
        garrisonQuality: { rookie: 0, veteran: city.garrison, elite: 0 },
        manpower: Math.max(0, manpowerCap(city, data.balance) - city.garrison)
      }
    ])
  );
  const officers = Object.fromEntries(data.officers.map((officer) => [officer.id, officer]));

  // 每名武将初始为无官职、未闲置、未受赏
  const careers = Object.fromEntries(
    Object.keys(officers).map((officerId) => [
      officerId,
      { idleMonths: 0, rewardCount: 0, officeId: null }
    ])
  );

  const state: GameState = {
    version: 2,
    date: { ...scenario.startDate },
    playerFactionId: scenario.playerFactionId,
    factions,
    cities,
    officers,
    armies: {},
    policies: [],
    treaties: [],
    relations: {},
    pendingEvents: [],
    flags: {},
    log: [],
    rng: { seed, counter: 0, forks: {} },
    weatherByRegion: {},
    inventories: {},
    equipment: {},
    personnel: { officers: careers, captives: [] }
  };

  assertValid(state);
  return deepFreeze(state);
}

/**
 * 数值形状校验：由契约层从 Zod schema **自动派生**的整数/范围清单驱动。
 *
 * 为什么不像以前那样手写字段清单：P5-04 死档事故的根因就是手写清单与 schema 漂移
 * （`assertValid` 只查范围、schema 查 `.int()`，浮点从中间漏成死档）。现在约束只有
 * `contracts/entities.ts` 一处来源，新增字段会自动被覆盖。
 * 也不用 Zod 直接 parse（实测慢 12.6x，一回合 300 次命令会到 404ms），这里只做数字比较。
 */
function assertNumericShape(state: GameState, errors: string[]): void {
  for (const [cityId, city] of Object.entries(state.cities)) {
    errors.push(...checkNumericConstraints(`城池 "${cityId}"`, city, CITY_NUMERIC_CONSTRAINTS));
  }
  for (const [officerId, officer] of Object.entries(state.officers)) {
    errors.push(
      ...checkNumericConstraints(`武将 "${officerId}"`, officer, OFFICER_NUMERIC_CONSTRAINTS)
    );
  }
  for (const [factionId, faction] of Object.entries(state.factions)) {
    errors.push(
      ...checkNumericConstraints(`势力 "${factionId}"`, faction, FACTION_NUMERIC_CONSTRAINTS)
    );
  }
  for (const [armyId, army] of Object.entries(state.armies)) {
    errors.push(...checkNumericConstraints(`军团 "${armyId}"`, army, ARMY_NUMERIC_CONSTRAINTS));
  }
}

/**
 * 状态不变式校验：引用完整性 + 基础一致性 + 数值形状（整数/范围）。
 * 用于 initGame 之后、每次命令 execute 之后与读档（loadSave）之后，违规即抛错（fail-closed）。
 *
 * 分工：**数值形状**从契约层派生（见 `contracts/numericConstraints.ts`），
 * **跨实体引用与业务不变式**（太守在不在本城、政策槽位冲突、路线连通等）留在这里手写，
 * 因为这些用 Zod 表达不了。
 */
export function assertValid(state: GameState): void {
  const errors: string[] = [];

  if (state.version !== 2) {
    errors.push(`version 必须为 2，当前 ${state.version}`);
  }
  if (state.date.month < 1 || state.date.month > 12) {
    errors.push(`非法月份 ${state.date.month}`);
  }

  if (Object.keys(state.cities).length === 0) {
    errors.push('城池集合为空');
  }

  // 数值形状（整数/范围）统一从契约层派生，覆盖所有实体；引用完整性在下方逐项校验。
  assertNumericShape(state, errors);

  const cityIds = new Set(Object.keys(state.cities));
  const factionIds = new Set(Object.keys(state.factions));
  const officerIds = new Set(Object.keys(state.officers));

  if (!factionIds.has(state.playerFactionId)) {
    errors.push(`玩家势力 "${state.playerFactionId}" 不存在（字段 playerFactionId）`);
  }

  for (const [cityId, city] of Object.entries(state.cities)) {
    if (!factionIds.has(city.factionId)) {
      errors.push(`孤立城池 "${cityId}"：factionId "${city.factionId}" 不存在`);
    }
    if (city.governorId !== null) {
      const governor = state.officers[city.governorId];
      if (governor === undefined) {
        errors.push(
          `城池 "${cityId}" 的 governorId "${city.governorId}" 不存在（字段 governorId）`
        );
      } else if (
        !governor.alive ||
        governor.factionId !== city.factionId ||
        governor.cityId !== city.id
      ) {
        errors.push(`城池 "${cityId}" 的太守 "${city.governorId}" 不在本城或不属于本势力`);
      }
    }
  }

  for (const [officerId, officer] of Object.entries(state.officers)) {
    if (officer.factionId !== null && !factionIds.has(officer.factionId)) {
      errors.push(`武将 "${officerId}" 的 factionId "${officer.factionId}" 不存在`);
    }
    if (officer.cityId !== null && !cityIds.has(officer.cityId)) {
      errors.push(`武将 "${officerId}" 的 cityId "${officer.cityId}" 不存在`);
    }
  }

  for (const [armyId, army] of Object.entries(state.armies)) {
    if (!factionIds.has(army.factionId)) {
      errors.push(`军团 "${armyId}" 的 factionId "${army.factionId}" 不存在`);
    }
    const leader = state.officers[army.leaderId];
    if (leader === undefined) {
      errors.push(`军团 "${armyId}" 的 leaderId "${army.leaderId}" 不存在`);
    } else if (leader.factionId !== army.factionId) {
      errors.push(`军团 "${armyId}" 的主将不属于该势力`);
    }
    for (const deputyId of army.deputyIds) {
      const deputy = state.officers[deputyId];
      if (deputy === undefined || deputy.factionId !== army.factionId) {
        errors.push(`军团 "${armyId}" 的副将 "${deputyId}" 不可用`);
      }
    }
    if (!cityIds.has(army.fromCityId)) {
      errors.push(`军团 "${armyId}" 的 fromCityId "${army.fromCityId}" 不存在`);
    }
    if (army.toCityId !== null && !cityIds.has(army.toCityId)) {
      errors.push(`军团 "${armyId}" 的 toCityId "${army.toCityId}" 不存在`);
    }
    const troopValues = [
      army.troops.infantry,
      army.troops.cavalry,
      army.troops.archer,
      army.troops.navy
    ];
    if (troopValues.some((value) => !Number.isInteger(value) || value < 0)) {
      errors.push(`军团 "${armyId}" 的兵力必须是非负整数`);
    }
    if (army.quality !== undefined) {
      const qualityTotal = army.quality.rookie + army.quality.veteran + army.quality.elite;
      const troopTotal = troopValues.reduce((sum, value) => sum + value, 0);
      if (qualityTotal !== troopTotal) {
        errors.push(`军团 "${armyId}" 的质量构成总数 ${qualityTotal} 与兵力 ${troopTotal} 不一致`);
      }
    }
    if (army.food < 0) {
      errors.push(`军团 "${armyId}" 的粮草不能为负`);
    }
    if (army.daysLeft < 0) {
      errors.push(`军团 "${armyId}" 的 daysLeft 不能为负`);
    }
    if (army.stance === 'march' && army.toCityId === null) {
      errors.push(`军团 "${armyId}" 行军中缺少目标城池`);
    }
    if (army.stance === 'siege' && army.toCityId === null) {
      errors.push(`军团 "${armyId}" 围城中缺少目标城池`);
    }
    if (army.formation !== undefined && typeof army.formation !== 'string') {
      errors.push(`军团 "${armyId}" 的 formation 必须是字符串`);
    }
    if (
      army.tactics !== undefined &&
      (!Array.isArray(army.tactics) || army.tactics.some((id) => typeof id !== 'string'))
    ) {
      errors.push(`军团 "${armyId}" 的 tactics 必须是字符串数组`);
    }
    if (army.duel !== undefined && typeof army.duel !== 'boolean') {
      errors.push(`军团 "${armyId}" 的 duel 必须是布尔值`);
    }
    if (army.siegeOnFailure !== undefined && typeof army.siegeOnFailure !== 'boolean') {
      errors.push(`军团 "${armyId}" 的 siegeOnFailure 必须是布尔值`);
    }
    if (army.route !== undefined) {
      if (!Array.isArray(army.route) || army.route.some((id) => typeof id !== 'string')) {
        errors.push(`军团 "${armyId}" 的 route 必须是字符串数组`);
      } else if (army.route.length > 0) {
        if (army.route[0] !== army.fromCityId) {
          errors.push(`军团 "${armyId}" 的 route 首城必须是出发城`);
        }
        for (let i = 1; i < army.route.length; i += 1) {
          const from = state.cities[army.route[i - 1]];
          const toId = army.route[i];
          if (from === undefined || !cityIds.has(toId) || !from.adjacent.includes(toId)) {
            errors.push(
              `军团 "${armyId}" 的 route 相邻城池 "${army.route[i - 1]}" → "${toId}" 不连通`
            );
          }
        }
        if (
          army.stance === 'march' &&
          army.toCityId !== null &&
          army.route[army.route.length - 1] !== army.toCityId
        ) {
          errors.push(`军团 "${armyId}" 的行军目标与 route 终点不一致`);
        }
        if (army.daysLeft > army.route.length - 1) {
          errors.push(`军团 "${armyId}" 的 daysLeft 超过 route 跳数`);
        }
      }
    }
    if (army.stance === 'defend' && army.route !== undefined && army.route.length > 0) {
      errors.push(`军团 "${armyId}" 驻防时 route 必须为空`);
    }
  }

  for (const [factionId, faction] of Object.entries(state.factions)) {
    const ruler = state.officers[faction.rulerId];
    if (!ruler || ruler.factionId !== factionId) {
      errors.push(
        `势力 "${factionId}" 的 rulerId "${faction.rulerId}" 不是本势力武将（字段 rulerId）`
      );
    }
    if (faction.heirId !== undefined && faction.heirId !== null) {
      const heir = state.officers[faction.heirId];
      if (!heir || !heir.alive || heir.factionId !== factionId) {
        errors.push(`势力 "${factionId}" 的 heirId "${faction.heirId}" 不是本势力存活武将`);
      } else if (heir.id === faction.rulerId) {
        errors.push(`势力 "${factionId}" 的储君不能是君主本人`);
      } else if (heir.bloodline !== true) {
        errors.push(`势力 "${factionId}" 的储君缺少血缘标记`);
      }
    }
  }

  for (const [key, value] of Object.entries(state.relations)) {
    const parts = key.split('|');
    if (parts.length !== 2 || !factionIds.has(parts[0] ?? '') || !factionIds.has(parts[1] ?? '')) {
      errors.push(`外交关系键 "${key}" 必须引用两个存在的势力`);
    } else if (relationKey(parts[0] ?? '', parts[1] ?? '') !== key) {
      errors.push(`外交关系键 "${key}" 必须按势力 id 字典序排列`);
    }
    if (!Number.isInteger(value) || value < -100 || value > 100) {
      errors.push(`外交关系 "${key}" 的值必须是 -100..100 的整数`);
    }
  }

  const treatyKeys = new Set<string>();
  for (const [index, treaty] of state.treaties.entries()) {
    if (!factionIds.has(treaty.a) || !factionIds.has(treaty.b) || treaty.a === treaty.b) {
      errors.push(`条约 #${index} 的双方势力非法`);
    }
    if (!['alliance', 'truce', 'marriage', 'vassal'].includes(treaty.type)) {
      errors.push(`条约 #${index} 的类型 "${treaty.type}" 非法`);
    }
    if (!Number.isInteger(treaty.monthsLeft) || treaty.monthsLeft < 1) {
      errors.push(`条约 #${index} 的 monthsLeft 必须是正整数`);
    }
    const key = `${relationKey(treaty.a, treaty.b)}:${treaty.type}`;
    if (treatyKeys.has(key)) {
      errors.push(`势力 "${treaty.a}" 与 "${treaty.b}" 重复签订 ${treaty.type} 条约`);
    }
    treatyKeys.add(key);
  }

  const pendingIds = new Set<string>();
  for (const event of state.pendingEvents) {
    if (pendingIds.has(event.id)) {
      errors.push(`待处理事件 id "${event.id}" 重复`);
    }
    pendingIds.add(event.id);
    if (event.eventId.length === 0) {
      errors.push(`待处理事件 "${event.id}" 缺少 eventId`);
    }
    if (event.due.month < 1 || event.due.month > 12 || event.due.year < 1) {
      errors.push(`待处理事件 "${event.id}" 的到期日期非法`);
    }
  }

  const policySlots = new Set<string>();
  const policyIds = new Set<string>();
  for (const [index, policy] of state.policies.entries()) {
    if (typeof policy.id !== 'string' || policy.id.length === 0) {
      errors.push(`政策 #${index} 缺少 id`);
    }
    if (!factionIds.has(policy.factionId)) {
      errors.push(`政策 #${index} 的 factionId "${policy.factionId}" 不存在`);
    }
    if (!Number.isInteger(policy.slot) || policy.slot < 0 || policy.slot > 2) {
      errors.push(`政策 #${index} 的 slot 必须是 0–2 的整数`);
    }
    if (!Number.isInteger(policy.progress) || policy.progress < 0 || policy.progress > 100) {
      errors.push(`政策 #${index} 的 progress 必须是 0–100 的整数`);
    }
    if (typeof policy.active !== 'boolean') {
      errors.push(`政策 #${index} 的 active 必须是布尔值`);
    } else if (policy.active !== policy.progress >= 100) {
      errors.push(`政策 #${index} 的 active 与 progress 不一致`);
    }
    if (!Number.isInteger(policy.monthsLeft) || policy.monthsLeft < 0) {
      errors.push(`政策 #${index} 的 monthsLeft 必须是非负整数`);
    }
    const slotKey = `${policy.factionId}:${policy.slot}`;
    if (policySlots.has(slotKey)) {
      errors.push(`势力 "${policy.factionId}" 的政策槽位 ${policy.slot} 重复`);
    }
    policySlots.add(slotKey);
    const idKey = `${policy.factionId}:${policy.id}`;
    if (policyIds.has(idKey)) {
      errors.push(`势力 "${policy.factionId}" 重复颁布政策 "${policy.id}"`);
    }
    policyIds.add(idKey);
  }

  for (const [key, value] of Object.entries(state.flags)) {
    if (!key.startsWith('intel.')) {
      continue;
    }
    if (!Number.isInteger(value) || value < 0 || value > 3) {
      errors.push(`情报等级 "${key}" 必须是 0–3 的整数`);
    }
  }

  const personnel = state.personnel;
  if (personnel === undefined || personnel === null) {
    errors.push('personnel 缺失');
  } else {
    const officeHolders = new Map<string, string>();
    for (const [officerId, career] of Object.entries(personnel.officers)) {
      if (typeof career !== 'object' || career === null) {
        errors.push(`武将 "${officerId}" 的 career 必须是对象`);
        continue;
      }
      if (!officerIds.has(officerId)) {
        errors.push(`personnel.officers 引用了不存在的武将 "${officerId}"`);
      }
      if (!Number.isInteger(career.idleMonths) || career.idleMonths < 0) {
        errors.push(`武将 "${officerId}" 的 idleMonths 必须是非负整数`);
      }
      if (!Number.isInteger(career.rewardCount) || career.rewardCount < 0) {
        errors.push(`武将 "${officerId}" 的 rewardCount 必须是非负整数`);
      }
      if (career.officeId !== null && typeof career.officeId !== 'string') {
        errors.push(`武将 "${officerId}" 的 officeId 必须是字符串或 null`);
      }

      if (career.officeId !== null) {
        const holder = state.officers[officerId];
        if (holder === undefined || !holder.alive) {
          errors.push(`武将 "${officerId}" 的官职缺少合法持有人`);
        } else if (holder.factionId === null) {
          errors.push(`武将 "${officerId}" 无势力却持有官职`);
        } else {
          if (state.factions[holder.factionId]?.rulerId === officerId) {
            errors.push(`君主 "${officerId}" 不能持有官职`);
          }
          const key = `${holder.factionId}:${career.officeId}`;
          if (officeHolders.has(key)) {
            errors.push(`势力 "${holder.factionId}" 的官职 "${career.officeId}" 重复任命`);
          }
          officeHolders.set(key, officerId);
        }
        for (const city of Object.values(state.cities)) {
          if (city.governorId === officerId) {
            errors.push(`武将 "${officerId}" 同时担任太守与中央官职`);
          }
        }
      }
    }

    if (!Array.isArray(personnel.captives)) {
      errors.push('personnel.captives 必须是数组');
    } else {
      const captiveIds = new Set<string>();
      for (const captive of personnel.captives) {
        if (captiveIds.has(captive.officerId)) {
          errors.push(`武将 "${captive.officerId}" 重复成为俘虏`);
        }
        captiveIds.add(captive.officerId);
        const captiveOfficer = state.officers[captive.officerId];
        if (captiveOfficer === undefined || !captiveOfficer.alive) {
          errors.push(`俘虏 "${captive.officerId}" 必须是存活武将`);
        } else {
          if (captiveOfficer.factionId !== null) {
            errors.push(`俘虏 "${captive.officerId}" 不能同时归属势力`);
          }
          if (captiveOfficer.cityId !== captive.cityId) {
            errors.push(`俘虏 "${captive.officerId}" 的所在城与俘虏记录不一致`);
          }
          for (const faction of Object.values(state.factions)) {
            if (faction.rulerId === captive.officerId) {
              errors.push(`君主 "${captive.officerId}" 不能成为俘虏`);
            }
          }
        }
        if (state.factions[captive.holderFactionId] === undefined) {
          errors.push(`俘虏 "${captive.officerId}" 的扣留势力不存在`);
        }
        if (state.cities[captive.cityId] === undefined) {
          errors.push(`俘虏 "${captive.officerId}" 的所在城不存在`);
        }
        for (const army of Object.values(state.armies)) {
          if (army.leaderId === captive.officerId || army.deputyIds.includes(captive.officerId)) {
            errors.push(`俘虏 "${captive.officerId}" 不能在军团任职`);
          }
        }
      }
    }
  }

  if (state.rng.counter < 0) {
    errors.push(`rng counter 不能为负：${state.rng.counter}`);
  }

  if (errors.length > 0) {
    throw new Error(`GameState 不变式校验失败：\n${errors.join('\n')}`);
  }
}
