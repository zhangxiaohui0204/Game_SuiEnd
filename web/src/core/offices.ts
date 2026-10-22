/**
 * 官职槽查询（P2-02）：中央官职挂在 personnel.officers[id].officeId，
 * 太守挂在 city.governorId；本模块只做只读派生，不写状态。
 *
 * 排序固定：中央官职按 balance 的 key 字典序，太守按 cityId 字典序，
 * 保证 UI/AI/测试拿到的空缺列表可复现。
 */
import type { Balance } from '../data/schemas';
import type { City, GameState, PostRef } from './types';

/** 某势力某中央官职的持有人；空槽返回 null。 */
export function officeHolderOf(
  state: GameState,
  factionId: string,
  officeId: string
): string | null {
  for (const officerId of Object.keys(state.personnel.officers).sort()) {
    const career = state.personnel.officers[officerId];
    const officer = state.officers[officerId];
    if (career?.officeId === officeId && officer?.factionId === factionId) {
      return officerId;
    }
  }
  return null;
}

/** 某武将担任太守的城池；不是有效太守返回 null（须在本城且属本势力）。 */
export function governorCityOf(
  state: GameState,
  officerId: string,
  cities: GameState['cities'] = state.cities
): City | null {
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive || officer.factionId === null) {
    return null;
  }
  const matched = Object.values(cities)
    .filter(
      (city) =>
        city.governorId === officerId &&
        city.factionId === officer.factionId &&
        officer.cityId === city.id
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return matched[0] ?? null;
}

/**
 * 某武将当前持有的职务（不校验太守是否有效，便于罢免清理历史脏数据）。
 * 只承认执行方自己势力内的太守位，避免越权操作敌城。
 */
export function heldPostOf(state: GameState, officerId: string, factionId: string): PostRef | null {
  const career = state.personnel.officers[officerId];
  if (career !== undefined && career.officeId !== null) {
    return { kind: 'office', officeId: career.officeId };
  }
  const cities = Object.values(state.cities)
    .filter((city) => city.governorId === officerId && city.factionId === factionId)
    .sort((a, b) => a.id.localeCompare(b.id));
  return cities.length === 0 ? null : { kind: 'governor', cityId: cities[0].id };
}

/** 本势力当前空缺的官职槽：中央官职在前，太守在后。 */
export function listVacantPosts(state: GameState, factionId: string, balance: Balance): PostRef[] {
  if (state.factions[factionId] === undefined) {
    return [];
  }

  const vacant: PostRef[] = [];
  for (const officeId of Object.keys(balance.office.central).sort()) {
    if (officeHolderOf(state, factionId, officeId) === null) {
      vacant.push({ kind: 'office', officeId });
    }
  }

  const cities = Object.values(state.cities)
    .filter((city) => city.factionId === factionId && city.governorId === null)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const city of cities) {
    vacant.push({ kind: 'governor', cityId: city.id });
  }
  return vacant;
}

/** 职务显示名：中央官职取配置名，太守取“城池名+太守”。日志与 UI 共用。 */
export function postLabel(post: PostRef, state: GameState, balance: Balance): string {
  if (post.kind === 'office') {
    return balance.office.central[post.officeId]?.name ?? post.officeId;
  }
  const city = state.cities[post.cityId];
  return city === undefined
    ? balance.office.governor.name
    : `${city.name}${balance.office.governor.name}`;
}
