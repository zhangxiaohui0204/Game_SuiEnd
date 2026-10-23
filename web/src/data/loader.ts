import { z } from 'zod';
import {
  BalanceSchema,
  CitySchema,
  FactionSchema,
  OfficerSchema,
  type GameData,
  type GameFiles
} from './schemas';

/** 解析单个数据文件的 JSON 文本；语法错误必须带上文件名（P0-08 验收项）。 */
export function parseJsonFile(fileName: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`数据文件 ${fileName} 不是合法 JSON`);
  }
}

function parseFile<T>(fileName: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    const first = result.error.issues[0]?.message ?? '';
    throw new Error(`数据文件 ${fileName} 校验失败，字段：${fields}；${first}`);
  }
  return result.data;
}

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
 * schema 校验 + 跨文件引用校验。所有错误都携带文件名与字段，
 * 满足“非法 JSON 报出文件与字段”的 P0-08 验收标准。
 */
export function validateGameData(files: GameFiles): GameData {
  const cities = parseFile('cities.json', z.array(CitySchema), files.cities);
  const factions = parseFile('factions.json', z.array(FactionSchema), files.factions);
  const officers = parseFile('officers.json', z.array(OfficerSchema), files.officers);
  const balance = parseFile('balance.json', BalanceSchema, files.balance);

  const errors: string[] = [];

  const cityIds = collectIds(
    'cities.json',
    cities.map((c) => c.id),
    errors
  );
  const factionIds = collectIds(
    'factions.json',
    factions.map((f) => f.id),
    errors
  );
  const officerIds = collectIds(
    'officers.json',
    officers.map((o) => o.id),
    errors
  );

  const cityById = new Map(cities.map((city) => [city.id, city]));
  for (const city of cities) {
    if (!factionIds.has(city.factionId)) {
      errors.push(
        `cities.json：城池 "${city.id}" 的 factionId "${city.factionId}" 不存在（字段 factionId）`
      );
    }
    if (city.governorId !== null && !officerIds.has(city.governorId)) {
      errors.push(
        `cities.json：城池 "${city.id}" 的 governorId "${city.governorId}" 不存在（字段 governorId）`
      );
    }
    for (const adjacentId of city.adjacent) {
      if (!cityIds.has(adjacentId)) {
        errors.push(
          `cities.json：城池 "${city.id}" 的相邻城池 "${adjacentId}" 不存在（字段 adjacent）`
        );
        continue;
      }
      const adjacent = cityById.get(adjacentId);
      if (adjacent !== undefined && !adjacent.adjacent.includes(city.id)) {
        errors.push(`cities.json：相邻关系不对称 "${city.id}" ↔ "${adjacentId}"（字段 adjacent）`);
      }
    }
  }

  if (cities.length > 0) {
    const start = cities[0]?.id;
    const visited = new Set<string>();
    const queue = start === undefined ? [] : [start];
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined || visited.has(current)) {
        continue;
      }
      visited.add(current);
      for (const adjacentId of cityById.get(current)?.adjacent ?? []) {
        if (!visited.has(adjacentId)) {
          queue.push(adjacentId);
        }
      }
    }
    if (visited.size !== cities.length) {
      const unreachable = cities.filter((city) => !visited.has(city.id)).map((city) => city.id);
      errors.push(
        `cities.json：城池邻接不连通，未连通：${unreachable.join('、')}（字段 adjacent）`
      );
    }
  }

  for (const officer of officers) {
    if (officer.factionId !== null && !factionIds.has(officer.factionId)) {
      errors.push(
        `officers.json：武将 "${officer.id}" 的 factionId "${officer.factionId}" 不存在（字段 factionId）`
      );
    }
    if (officer.cityId !== null && !cityIds.has(officer.cityId)) {
      errors.push(
        `officers.json：武将 "${officer.id}" 的 cityId "${officer.cityId}" 不存在（字段 cityId）`
      );
    }
    if (
      officer.factionId !== null &&
      officer.cityId !== null &&
      cityById.get(officer.cityId)?.factionId !== officer.factionId
    ) {
      errors.push(
        `officers.json：武将 "${officer.id}" 所在城 "${officer.cityId}" 不属于势力 "${officer.factionId}"（字段 factionId/cityId）`
      );
    }
  }

  for (const faction of factions) {
    const ruler = officers.find((officer) => officer.id === faction.rulerId);
    if (!ruler || ruler.factionId !== faction.id) {
      errors.push(
        `factions.json：势力 "${faction.id}" 的 rulerId "${faction.rulerId}" 不是本势力武将（字段 rulerId）`
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(`游戏数据交叉校验失败：\n${errors.join('\n')}`);
  }

  return deepFreeze({ cities, factions, officers, balance });
}

function collectIds(fileName: string, ids: string[], errors: string[]): Set<string> {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      errors.push(`${fileName}：ID 重复 "${id}"（字段 id）`);
    }
    seen.add(id);
  }
  return seen;
}

const DATA_FILES = ['cities', 'factions', 'officers', 'balance'] as const;

/** 运行时入口：从宿主 /data/ 目录加载并校验全部数据。 */
export async function loadGameData(base = '/data/'): Promise<GameData> {
  const texts = await Promise.all(
    DATA_FILES.map(async (name) => {
      const response = await fetch(`${base}${name}.json`, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`数据文件 ${name}.json 加载失败：HTTP ${response.status}`);
      }
      return parseJsonFile(`${name}.json`, await response.text());
    })
  );
  return validateGameData({
    cities: texts[0] as unknown[],
    factions: texts[1] as unknown[],
    officers: texts[2] as unknown[],
    balance: texts[3]
  });
}
