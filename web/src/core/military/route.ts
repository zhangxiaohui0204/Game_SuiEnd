import type {
  Army,
  GameState
} from '../types';

/** 行军路线（P2-03）：含出发城与目标城，ETA 以跳数计。 */
export interface MarchRoute {
  path: string[];
  etaMonths: number;
}

/** 取军团路线；旧档没有 route 时按出发城→目标城兜底。 */
export function routeOf(army: Army): string[] {
  if (army.route !== undefined && army.route.length > 0) {
    return army.route;
  }
  if (army.toCityId !== null) {
    return [army.fromCityId, army.toCityId];
  }
  return [];
}

/** 军团当前所在城：驻防取出发城，行军按剩余跳数推导已走到的城。 */
export function currentCityOf(army: Army): string {
  if (army.stance === 'siege' && army.toCityId !== null) {
    return army.toCityId;
  }
  if (army.stance !== 'march' || army.toCityId === null) {
    return army.fromCityId;
  }
  const route = routeOf(army);
  if (route.length < 2) {
    return army.fromCityId;
  }
  const index = Math.min(route.length - 1, Math.max(0, route.length - 1 - army.daysLeft));
  return route[index] ?? army.fromCityId;
}

/**
 * BFS 求安全路线：中间城必须归本势力，目标城可敌可友。
 * 邻接按字典序展开，保证同跳数路线可复现。
 */
export function findMarchRoute(
  state: GameState,
  army: Army,
  targetCityId: string
): MarchRoute | null {
  if (targetCityId === army.fromCityId || state.cities[army.fromCityId] === undefined) {
    return null;
  }
  if (state.cities[targetCityId] === undefined) {
    return null;
  }

  const queue: string[][] = [[army.fromCityId]];
  const visited = new Set<string>([army.fromCityId]);
  while (queue.length > 0) {
    const path = queue.shift();
    if (path === undefined) {
      break;
    }
    const last = path[path.length - 1];
    if (last === targetCityId) {
      return { path, etaMonths: path.length - 1 };
    }
    const city = state.cities[last];
    if (city === undefined) {
      continue;
    }
    for (const nextId of [...city.adjacent].sort()) {
      if (visited.has(nextId)) {
        continue;
      }
      const next = state.cities[nextId];
      if (next === undefined) {
        continue;
      }
      if (next.factionId !== army.factionId && nextId !== targetCityId) {
        continue;
      }
      visited.add(nextId);
      queue.push([...path, nextId]);
    }
  }
  return null;
}
