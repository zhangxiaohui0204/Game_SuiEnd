/**
 * 存档序列化（P1-10b，docs/superpowers/specs/2026-10-19-save-system-design.md §3）。
 *
 * 契约：
 * - SaveFile v1：format/version/createdAt/updatedAt/meta/state/checksum；
 * - checksum 是 FNV-1a（防手改，非安全用途），对 {meta,state} 的规范化 JSON 计算；
 * - 迁移链：v1 为当前版本；未来版本在 MIGRATIONS 中逐级升级，未知版本 fail-closed；
 * - 反序列化：包络 → 迁移 → state 形状校验 → checksum → assertValid → 深冻结；
 * - 任何缺失/类型错误/校验和不符都返回 E_SAVE_VERSION，绝不产生半初始化状态。
 */
import { CitySchema, FactionSchema, OfficerSchema } from '../data/schemas';
import { LOG_LIMIT, turnIndex } from './log';
import { assertValid, deepFreeze } from './state';
import type {
  Army,
  ErrorCode,
  GameDate,
  GameState,
  LogEntry,
  PendingEvent,
  PolicyState,
  Rng,
  Treaty,
  TroopMix,
  WeatherState
} from './types';

export const SAVE_FORMAT = 'sui-end-save';
export const SAVE_VERSION = 1;

export interface SaveMeta {
  factionId: string;
  factionName: string;
  date: GameDate;
  playtimeSec: number;
  scenarioId: string;
  turnCount: number;
  /** 槽位卡截图，WebP base64，≤50KB；空为 ""。 */
  thumbnail: string;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_VERSION;
  createdAt: string;
  updatedAt: string;
  meta: SaveMeta;
  state: GameState;
  checksum: string;
}

export type DeserializeResult =
  { ok: true; state: GameState } | { ok: false; code: ErrorCode; message: string };

/** FNV-1a 32 位；输出 8 位十六进制小写。 */
export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function checksumOf(meta: SaveMeta, state: GameState): string {
  return fnv1a(JSON.stringify({ meta, state }));
}

/** 由当前状态派生槽位卡元数据；factionName/turnCount 从 state 读取，避免两处口径。 */
export function buildSaveMeta(
  state: GameState,
  scenarioId: string,
  playtimeSec: number,
  thumbnail: string
): SaveMeta {
  const faction = state.factions[state.playerFactionId];
  return {
    factionId: state.playerFactionId,
    factionName: faction?.name ?? state.playerFactionId,
    date: { ...state.date },
    playtimeSec: Math.max(0, Math.round(playtimeSec)),
    scenarioId,
    turnCount: turnIndex(state.date),
    thumbnail
  };
}

// ---------- 形状校验（fail-closed，不使用异常传递） ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGameDate(value: unknown): value is GameDate {
  return (
    isRecord(value) &&
    typeof value.year === 'number' &&
    Number.isInteger(value.year) &&
    typeof value.month === 'number' &&
    Number.isInteger(value.month) &&
    value.month >= 1 &&
    value.month <= 12
  );
}

function isStringRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }
  return Object.keys(value).every((key) => key.length > 0);
}

function isStat(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

function isTroopMix(value: unknown): value is TroopMix {
  return (
    isRecord(value) &&
    typeof value.infantry === 'number' &&
    typeof value.cavalry === 'number' &&
    typeof value.archer === 'number' &&
    typeof value.navy === 'number' &&
    [value.infantry, value.cavalry, value.archer, value.navy].every(
      (item) => Number.isInteger(item) && item >= 0
    )
  );
}

function isRng(value: unknown): value is Rng {
  return (
    isRecord(value) &&
    typeof value.seed === 'number' &&
    Number.isInteger(value.seed) &&
    typeof value.counter === 'number' &&
    Number.isInteger(value.counter) &&
    value.counter >= 0 &&
    isRecord(value.forks) &&
    Object.values(value.forks).every(
      (item) => typeof item === 'number' && Number.isInteger(item) && item >= 0
    )
  );
}

function isArmy(value: unknown): value is Army {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.factionId === 'string' &&
    typeof value.leaderId === 'string' &&
    Array.isArray(value.deputyIds) &&
    value.deputyIds.every((item) => typeof item === 'string') &&
    isTroopMix(value.troops) &&
    typeof value.food === 'number' &&
    Number.isInteger(value.food) &&
    value.food >= 0 &&
    isStat(value.morale) &&
    isStat(value.training) &&
    typeof value.fromCityId === 'string' &&
    (value.toCityId === null || typeof value.toCityId === 'string') &&
    typeof value.daysLeft === 'number' &&
    Number.isInteger(value.daysLeft) &&
    value.daysLeft >= 0 &&
    (value.route === undefined ||
      (Array.isArray(value.route) && value.route.every((item) => typeof item === 'string'))) &&
    (value.formation === undefined || typeof value.formation === 'string') &&
    (value.tactics === undefined ||
      (Array.isArray(value.tactics) && value.tactics.every((item) => typeof item === 'string'))) &&
    (value.duel === undefined || typeof value.duel === 'boolean') &&
    (value.siegeOnFailure === undefined || typeof value.siegeOnFailure === 'boolean') &&
    (value.stance === 'march' ||
      value.stance === 'siege' ||
      value.stance === 'defend' ||
      value.stance === 'retreat')
  );
}

function isPolicyState(value: unknown): value is PolicyState {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.factionId === 'string' &&
    typeof value.slot === 'number' &&
    Number.isInteger(value.slot) &&
    value.slot >= 0 &&
    value.slot <= 2 &&
    typeof value.progress === 'number' &&
    typeof value.monthsLeft === 'number' &&
    typeof value.active === 'boolean'
  );
}

function isTreaty(value: unknown): value is Treaty {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.a === 'string' &&
    typeof value.b === 'string' &&
    (value.type === 'alliance' ||
      value.type === 'truce' ||
      value.type === 'marriage' ||
      value.type === 'vassal') &&
    typeof value.monthsLeft === 'number' &&
    Number.isInteger(value.monthsLeft) &&
    value.monthsLeft >= 0
  );
}

function isPendingEvent(value: unknown): value is PendingEvent {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.eventId === 'string' &&
    isGameDate(value.due) &&
    (value.payload === undefined || isRecord(value.payload))
  );
}

function isLogEntry(value: unknown): value is LogEntry {
  return (
    isRecord(value) &&
    typeof value.turn === 'number' &&
    Number.isInteger(value.turn) &&
    value.turn >= 1 &&
    typeof value.text === 'string'
  );
}

function isOfficerCareer(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.idleMonths === 'number' &&
    Number.isInteger(value.idleMonths) &&
    value.idleMonths >= 0 &&
    typeof value.rewardCount === 'number' &&
    Number.isInteger(value.rewardCount) &&
    value.rewardCount >= 0 &&
    (value.officeId === null || typeof value.officeId === 'string')
  );
}

function isCaptive(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.officerId === 'string' &&
    typeof value.holderFactionId === 'string' &&
    typeof value.cityId === 'string' &&
    (value.originalFactionId === null || typeof value.originalFactionId === 'string') &&
    isGameDate(value.capturedAt)
  );
}

function isPersonnelState(value: unknown): boolean {
  return (
    isRecord(value) &&
    isStringRecord(value.officers) &&
    Object.values(value.officers).every(isOfficerCareer) &&
    Array.isArray(value.captives) &&
    value.captives.every(isCaptive)
  );
}

function isWeatherState(value: unknown): value is WeatherState {
  return (
    isRecord(value) &&
    typeof value.regionId === 'string' &&
    typeof value.weatherId === 'string' &&
    isGameDate(value.startedAt) &&
    isGameDate(value.endsAt) &&
    (value.severity === 1 || value.severity === 2 || value.severity === 3)
  );
}

function isCityValid(value: unknown): boolean {
  return CitySchema.safeParse(value).success;
}

function isFactionValid(value: unknown): boolean {
  return FactionSchema.safeParse(value).success;
}

function isOfficerValid(value: unknown): boolean {
  return OfficerSchema.safeParse(value).success;
}

/** state 全量形状校验；字段清单与 types.GameState 一一对应。 */
function validateStateShape(value: unknown): value is GameState {
  if (!isRecord(value)) {
    return false;
  }
  const state = value as Partial<GameState>;
  if (
    state.version !== SAVE_VERSION ||
    !isGameDate(state.date) ||
    typeof state.playerFactionId !== 'string'
  ) {
    return false;
  }
  if (
    !isStringRecord(state.factions) ||
    !isStringRecord(state.cities) ||
    !isStringRecord(state.officers) ||
    !isStringRecord(state.armies)
  ) {
    return false;
  }
  if (
    Object.values(state.factions).some((faction) => !isFactionValid(faction)) ||
    Object.values(state.cities).some((city) => !isCityValid(city)) ||
    Object.values(state.officers).some((officer) => !isOfficerValid(officer)) ||
    Object.values(state.armies).some((army) => !isArmy(army))
  ) {
    return false;
  }
  if (
    !Array.isArray(state.policies) ||
    !state.policies.every(isPolicyState) ||
    !Array.isArray(state.treaties) ||
    !state.treaties.every(isTreaty) ||
    !Array.isArray(state.pendingEvents) ||
    !state.pendingEvents.every(isPendingEvent) ||
    !Array.isArray(state.log) ||
    !state.log.every(isLogEntry) ||
    state.log.length > LOG_LIMIT
  ) {
    return false;
  }
  if (!isRng(state.rng)) {
    return false;
  }
  if (
    !isStringRecord(state.relations) ||
    !Object.values(state.relations).every(
      (item) => typeof item === 'number' && Number.isInteger(item) && item >= -100 && item <= 100
    )
  ) {
    return false;
  }
  if (
    typeof state.flags !== 'object' ||
    state.flags === null ||
    Array.isArray(state.flags) ||
    !Object.values(state.flags).every((item) => typeof item === 'number' && Number.isInteger(item))
  ) {
    return false;
  }
  if (
    !isStringRecord(state.weatherByRegion) ||
    !Object.values(state.weatherByRegion).every(isWeatherState) ||
    !isStringRecord(state.inventories) ||
    !isStringRecord(state.equipment)
  ) {
    return false;
  }
  if (state.personnel !== undefined && !isPersonnelState(state.personnel)) {
    return false;
  }
  return true;
}

function isMeta(value: unknown): value is SaveMeta {
  if (
    !isRecord(value) ||
    typeof value.factionId !== 'string' ||
    typeof value.factionName !== 'string' ||
    !isGameDate(value.date) ||
    typeof value.playtimeSec !== 'number' ||
    !Number.isInteger(value.playtimeSec) ||
    value.playtimeSec < 0 ||
    typeof value.scenarioId !== 'string' ||
    typeof value.turnCount !== 'number' ||
    !Number.isInteger(value.turnCount) ||
    value.turnCount < 1 ||
    typeof value.thumbnail !== 'string'
  ) {
    return false;
  }
  return value.thumbnail.length <= 70_000;
}

/** 迁移链：key 为存档版本，返回升级到下一版本的视图；当前只有 v1。 */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  1: (raw) => raw
};

function fail(message: string): DeserializeResult {
  return { ok: false, code: 'E_SAVE_VERSION', message };
}

/** 旧档没有 personnel 字段；checksum 校验通过后补空切片，再走不变式校验。 */
function withPersonnel(state: GameState): GameState {
  if (state.personnel !== undefined) {
    return state;
  }
  return { ...state, personnel: { officers: {}, captives: [] } };
}

/** 反序列化入口：接受已 JSON.parse 的值或字符串，fail-closed。 */
export function deserializeSave(raw: unknown): DeserializeResult {
  let file: unknown = raw;
  if (typeof raw === 'string') {
    try {
      file = JSON.parse(raw);
    } catch {
      return fail('存档不是合法 JSON');
    }
  }
  if (!isRecord(file)) {
    return fail('存档必须是 JSON 对象');
  }
  if (file.format !== SAVE_FORMAT) {
    return fail(`存档格式不符：期望 ${SAVE_FORMAT}`);
  }
  if (typeof file.version !== 'number' || !Number.isInteger(file.version)) {
    return fail('存档版本字段非法');
  }

  // 迁移链：从存档版本逐级升级到当前版本；缺口即 fail-closed。
  let current = file;
  let version = file.version as number;
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (migrate === undefined) {
      return fail(`缺少从存档版本 ${version} 升级的迁移步骤`);
    }
    current = migrate(current);
    version += 1;
  }
  if (version !== SAVE_VERSION) {
    return fail(`存档版本 ${version} 高于当前支持的 ${SAVE_VERSION}，请升级游戏`);
  }

  if (!isMeta(current.meta)) {
    return fail('存档 meta 缺少合法字段');
  }
  if (!validateStateShape(current.state)) {
    return fail('存档 state 形状校验失败');
  }

  const expected = checksumOf(current.meta, current.state as GameState);
  if (current.checksum !== expected) {
    return fail('存档校验和不符，文件可能被修改或损坏');
  }

  const normalized = withPersonnel(current.state as GameState);
  try {
    assertValid(normalized);
  } catch (error) {
    return fail(`存档未通过不变式校验：${error instanceof Error ? error.message : String(error)}`);
  }

  return { ok: true, state: deepFreeze(normalized) };
}

export function serializeSave(state: GameState, meta: SaveMeta, timestamp: string): SaveFile {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    createdAt: timestamp,
    updatedAt: timestamp,
    meta,
    state,
    checksum: checksumOf(meta, state)
  };
}
