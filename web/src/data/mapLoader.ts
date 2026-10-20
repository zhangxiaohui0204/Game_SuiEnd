/**
 * 地图数据加载与交叉校验（P1-05）。
 * map.json 只存投影、坐标、道路、河流；归属与势力色由 GameState 计算。
 * 道路与 cities.json 的 adjacent 必须双向一致，避免两套邻接漂移。
 */
import { MapSchema, type City, type MapData, type MapProjection } from './schemas';
import { deepFreeze, parseJsonFile } from './loader';

/** 经纬度是否落在投影范围内。 */
export function isWithinProjection(projection: MapProjection, lon: number, lat: number): boolean {
  return (
    lon >= projection.lonMin &&
    lon <= projection.lonMax &&
    lat >= projection.latMin &&
    lat <= projection.latMax
  );
}

function roadKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

/** schema 校验 + 与城池数据交叉校验；任何不一致都带文件名与字段抛错。 */
export function validateMapData(value: unknown, cities: City[]): MapData {
  const result = MapSchema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    const first = result.error.issues[0]?.message ?? '';
    throw new Error(`数据文件 map.json 校验失败，字段：${fields}；${first}`);
  }

  const map = result.data;
  const errors: string[] = [];
  const cityById = new Map(cities.map((city) => [city.id, city]));
  const nodeIds = new Set(Object.keys(map.cities));

  for (const city of cities) {
    if (!nodeIds.has(city.id)) {
      errors.push(`map.json：城池 "${city.id}" 缺少坐标（字段 cities.${city.id}）`);
    }
  }
  for (const id of nodeIds) {
    if (!cityById.has(id)) {
      errors.push(`map.json：坐标节点 "${id}" 不存在于 cities.json（字段 cities.${id}）`);
    }
  }
  for (const [id, node] of Object.entries(map.cities)) {
    if (!isWithinProjection(map.projection, node.lon, node.lat)) {
      errors.push(`map.json：城池 "${id}" 坐标超出投影范围（字段 cities.${id}）`);
    }
  }

  const roadKeys = new Set<string>();
  for (const road of map.roads) {
    const from = cityById.get(road.from);
    const to = cityById.get(road.to);
    if (!from || !to) {
      errors.push(`map.json：道路端点不存在（"${road.from}" → "${road.to}"，字段 roads）`);
      continue;
    }
    if (road.from === road.to) {
      errors.push(`map.json：道路不能连接自身（"${road.from}"，字段 roads）`);
      continue;
    }

    const key = roadKey(road.from, road.to);
    if (roadKeys.has(key)) {
      errors.push(`map.json：道路重复（"${road.from}" ↔ "${road.to}"，字段 roads）`);
    }
    roadKeys.add(key);

    if (!from.adjacent.includes(road.to) || !to.adjacent.includes(road.from)) {
      errors.push(
        `map.json：道路 "${road.from}" ↔ "${road.to}" 与 cities.json 的 adjacent 不一致（字段 roads）`
      );
    }
    for (const [lon, lat] of road.waypoints ?? []) {
      if (!isWithinProjection(map.projection, lon, lat)) {
        errors.push(
          `map.json：道路 "${road.from}" ↔ "${road.to}" 的控制点超出投影范围（字段 roads）`
        );
      }
    }
  }

  const missing = new Set<string>();
  for (const city of cities) {
    for (const adjacentId of city.adjacent) {
      const key = roadKey(city.id, adjacentId);
      if (!roadKeys.has(key) && !missing.has(key)) {
        missing.add(key);
        errors.push(`map.json：缺少道路 "${city.id}" ↔ "${adjacentId}"（字段 roads）`);
      }
    }
  }

  for (const river of map.rivers ?? []) {
    for (const [lon, lat] of river.points) {
      if (!isWithinProjection(map.projection, lon, lat)) {
        errors.push(`map.json：河流 "${river.id}" 的点超出投影范围（字段 rivers.${river.id}）`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`地图数据交叉校验失败：\n${errors.join('\n')}`);
  }
  // 与 validateGameData 一致：地图数据是只读内容，冻结后避免 UI 误改。
  return deepFreeze(map);
}

/** 运行时入口：从宿主 /data/ 拉取 map.json，并与已校验的城池数据交叉校验。 */
export async function loadMapData(cities: City[], base = '/data/'): Promise<MapData> {
  const response = await fetch(`${base}map.json`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`数据文件 map.json 加载失败：HTTP ${response.status}`);
  }
  return validateMapData(parseJsonFile('map.json', await response.text()), cities);
}
