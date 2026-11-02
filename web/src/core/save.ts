/**
 * 存档序列化（P1-10b，docs/superpowers/specs/2026-10-19-save-system-design.md §3；
 * 版本链与顺序见 docs/superpowers/specs/2026-10-27-p4-06-save-migration-design.md）。
 *
 * 契约：
 * - SaveFile：format/version/createdAt/updatedAt/meta/state/checksum（version 与 state.version 同为 2）；
 * - checksum 是 FNV-1a（防手改，非安全用途），对迁移前 {meta,state} 的规范化 JSON 计算；
 * - 反序列化九步：JSON → format → 内外版本一致 → meta → 校验和 → 迁移 → 形状 → 不变式 → 深冻结；
 *   校验和必须在迁移之前，否则迁移改动 state 会让合法旧档被误判损坏；
 * - 迁移链：MIGRATIONS[n] 逐级升版本，缺步骤或宿主版本过高一律 fail-closed；
 * - 任何缺失/类型错误/校验和不符都返回 E_SAVE_VERSION，绝不产生半初始化状态、绝不抛异常。
 */
import { CitySchema, FactionSchema, OfficerSchema } from '../contracts/entities';
import { armyQuality, cityGarrisonMix, cityGarrisonQuality } from './battle';
import { manpowerCap } from './economy';
import { LOG_LIMIT, turnIndex } from './log';
import { assertValid, deepFreeze } from './state';
import type {
  Army,
  Balance,
  City,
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
export const SAVE_VERSION = 2;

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

/** 失败种类：版本高于当前 → too-new（提示升级游戏）；其余全部 → corrupt。 */
export type SaveFailureKind = 'too-new' | 'corrupt';

export type DeserializeResult =
  | { ok: true; state: GameState }
  | { ok: false; code: 'E_SAVE_VERSION'; kind: SaveFailureKind; message: string };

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

/**
 * 实体级形状校验，返回首个不合法的实体路径（如 `cities.taiyuan`），全部合法时返回 null。
 * 只用于诊断：死档排查时「哪个实体坏了」比「形状校验失败」有用得多。
 */
function firstInvalidEntityPath(value: unknown): string | null {
  if (!isRecord(value)) {
    return 'state';
  }
  const state = value as Partial<GameState>;
  if (
    state.version !== SAVE_VERSION ||
    !isGameDate(state.date) ||
    typeof state.playerFactionId !== 'string'
  ) {
    return 'version/date/playerFactionId';
  }
  if (
    !isStringRecord(state.factions) ||
    !isStringRecord(state.cities) ||
    !isStringRecord(state.officers) ||
    !isStringRecord(state.armies)
  ) {
    return 'factions/cities/officers/armies 不是合法记录';
  }
  for (const [id, faction] of Object.entries(state.factions)) {
    if (!isFactionValid(faction)) {
      return `factions.${id}`;
    }
  }
  for (const [id, city] of Object.entries(state.cities)) {
    if (!isCityValid(city)) {
      return `cities.${id}`;
    }
  }
  for (const [id, officer] of Object.entries(state.officers)) {
    if (!isOfficerValid(officer)) {
      return `officers.${id}`;
    }
  }
  for (const [id, army] of Object.entries(state.armies)) {
    if (!isArmy(army)) {
      return `armies.${id}`;
    }
  }
  return null;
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

// ---------- 迁移链（v1 → v2 起） ----------

/** 迁移上下文：回填兵役池等字段需要平衡配置，与 initGame 同源。 */
export interface MigrationContext {
  balance: Balance;
}

/** 单步迁移：输入原始包络，返回升级一级后的包络。 */
type MigrationStep = (
  file: Record<string, unknown>,
  context: MigrationContext
) => Record<string, unknown>;

const TROOP_KEY_NAMES = ['infantry', 'cavalry', 'archer', 'navy'] as const;
const QUALITY_KEY_NAMES = ['rookie', 'veteran', 'elite'] as const;

/**
 * 求一组字段的整数之和；任一字段缺失或非整数返回 null。
 * 迁移在形状校验之前运行，原始数据可能是畸形对象，故一律防御性取值。
 */
function sumIntegerFields(value: unknown, keys: readonly string[]): number | null {
  if (!isRecord(value)) {
    return null;
  }
  let sum = 0;
  for (const key of keys) {
    const item = value[key];
    if (typeof item !== 'number' || !Number.isInteger(item)) {
      return null;
    }
    sum += item;
  }
  return sum;
}

/**
 * v1 → v2：补齐 P4 新增字段（兵役池/马匹/兵种质量/人事）并升版本号。
 * 只补齐与规范化，不改写已有合法数值、不删除字段；口径与运行时兜底函数一致。
 */
function migrateV1ToV2(
  file: Record<string, unknown>,
  context: MigrationContext
): Record<string, unknown> {
  const { balance } = context;
  const rawState = file.state;
  if (!isRecord(rawState)) {
    // state 非对象：仅升包络版本，交给后续形状校验报 corrupt。
    return { ...file, version: SAVE_VERSION };
  }

  const state: Record<string, unknown> = { ...rawState, version: SAVE_VERSION };

  // 城池：manpower / garrisonMix / garrisonQuality
  if (isRecord(rawState.cities)) {
    const cities: Record<string, unknown> = {};
    for (const [cityId, rawCity] of Object.entries(rawState.cities)) {
      // garrison/terrain 不可用时跳过整城回填（保持原值，交给形状校验报错）。
      if (
        !isRecord(rawCity) ||
        typeof rawCity.garrison !== 'number' ||
        !Number.isInteger(rawCity.garrison) ||
        typeof rawCity.terrain !== 'string'
      ) {
        cities[cityId] = rawCity;
        continue;
      }
      const city = rawCity as unknown as City;
      const nextCity: Record<string, unknown> = { ...rawCity };
      if (typeof nextCity.manpower !== 'number') {
        nextCity.manpower = Math.max(0, manpowerCap(city, balance) - city.garrison);
      }
      if (sumIntegerFields(nextCity.garrisonMix, TROOP_KEY_NAMES) !== city.garrison) {
        nextCity.garrisonMix = cityGarrisonMix(city, balance);
      }
      if (sumIntegerFields(nextCity.garrisonQuality, QUALITY_KEY_NAMES) !== city.garrison) {
        nextCity.garrisonQuality = cityGarrisonQuality(city);
      }
      cities[cityId] = nextCity;
    }
    state.cities = cities;
  }

  // 势力：horses 按 initialHorses 一次性发放
  if (isRecord(rawState.factions)) {
    const factions: Record<string, unknown> = {};
    for (const [factionId, rawFaction] of Object.entries(rawState.factions)) {
      if (!isRecord(rawFaction)) {
        factions[factionId] = rawFaction;
        continue;
      }
      const nextFaction: Record<string, unknown> = { ...rawFaction };
      if (typeof nextFaction.horses !== 'number') {
        nextFaction.horses = balance.factionTraits?.[factionId]?.initialHorses ?? 0;
      }
      factions[factionId] = nextFaction;
    }
    state.factions = factions;
  }

  // 军团：quality（缺省或总数与兵力不符时按全劲旅兜底）
  if (isRecord(rawState.armies)) {
    const armies: Record<string, unknown> = {};
    for (const [armyId, rawArmy] of Object.entries(rawState.armies)) {
      const troopTotal = isRecord(rawArmy)
        ? sumIntegerFields(rawArmy.troops, TROOP_KEY_NAMES)
        : null;
      if (!isRecord(rawArmy) || troopTotal === null) {
        armies[armyId] = rawArmy;
        continue;
      }
      const nextArmy: Record<string, unknown> = { ...rawArmy };
      if (sumIntegerFields(nextArmy.quality, QUALITY_KEY_NAMES) !== troopTotal) {
        nextArmy.quality = armyQuality(rawArmy as unknown as Army);
      }
      armies[armyId] = nextArmy;
    }
    state.armies = armies;
  }

  // 人事：旧档缺 personnel 时补空切片（语义同原 withPersonnel）
  if (state.personnel === undefined) {
    state.personnel = { officers: {}, captives: [] };
  }

  return { ...file, version: SAVE_VERSION, state };
}

/** 迁移链：key 为存档版本，返回升级到下一版本的视图。 */
const MIGRATIONS: Record<number, MigrationStep> = { 1: migrateV1ToV2 };

function fail(kind: SaveFailureKind, message: string): DeserializeResult {
  return { ok: false, code: 'E_SAVE_VERSION', kind, message };
}

/** 反序列化入口：接受已 JSON.parse 的值或字符串，fail-closed（九步见文件头）。 */
export function deserializeSave(raw: unknown, context: MigrationContext): DeserializeResult {
  // 1. JSON 可解析且为对象
  let file: unknown = raw;
  if (typeof raw === 'string') {
    try {
      file = JSON.parse(raw);
    } catch {
      return fail('corrupt', '存档不是合法 JSON');
    }
  }
  if (!isRecord(file)) {
    return fail('corrupt', '存档必须是 JSON 对象');
  }

  // 2. format
  if (file.format !== SAVE_FORMAT) {
    return fail('corrupt', `存档格式不符：期望 ${SAVE_FORMAT}`);
  }

  // 3. 包络版本为整数，且与内层 state.version 相等（防止手改包络绕过/伪造迁移）
  const envelopeVersion = file.version;
  if (typeof envelopeVersion !== 'number' || !Number.isInteger(envelopeVersion)) {
    return fail('corrupt', '存档版本字段非法');
  }
  if (!isRecord(file.state)) {
    return fail('corrupt', '存档 state 必须是 JSON 对象');
  }
  const stateVersion = file.state.version;
  if (typeof stateVersion !== 'number' || !Number.isInteger(stateVersion)) {
    return fail('corrupt', '存档版本字段非法');
  }
  if (stateVersion !== envelopeVersion) {
    return fail('corrupt', `存档版本不一致：包络 v${envelopeVersion}，state v${stateVersion}`);
  }
  // 版本高于当前：尽早判定。这类档的校验和算法可能已随新版本变化，
  // 若放到校验和之后会被误报成"损坏"，而"请升级游戏"才是可行动的提示。
  if (envelopeVersion > SAVE_VERSION) {
    return fail(
      'too-new',
      `存档版本 ${envelopeVersion} 高于当前支持的 ${SAVE_VERSION}，请升级游戏`
    );
  }

  // 4. meta 形状
  if (!isMeta(file.meta)) {
    return fail('corrupt', '存档 meta 缺少合法字段');
  }

  // 5. 校验和必须在迁移之前：历史旧档的校验和是对未迁移载荷计算的
  const expected = checksumOf(file.meta, file.state as unknown as GameState);
  if (file.checksum !== expected) {
    return fail('corrupt', '存档校验和不符，文件可能被修改或损坏');
  }

  // 6. 版本链迁移；缺步骤 → corrupt（"高于当前"已在第 3 步判定）
  let current = file;
  let version = envelopeVersion;
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (migrate === undefined) {
      return fail('corrupt', `缺少从存档版本 ${version} 升级的迁移步骤`);
    }
    try {
      current = migrate(current, context);
    } catch (error) {
      return fail(
        'corrupt',
        `存档迁移失败：${error instanceof Error ? error.message : String(error)}`
      );
    }
    version += 1;
  }

  // 7. 迁移后形状校验（要求 state.version === SAVE_VERSION）
  if (!validateStateShape(current.state)) {
    const badPath = firstInvalidEntityPath(current.state);
    return fail(
      'corrupt',
      badPath === null
        ? '存档 state 形状校验失败'
        : `存档 state 形状校验失败：${badPath} 不符合实体契约（可能是旧版本写入的非法字段值）`
    );
  }

  // 8. 不变式校验
  try {
    assertValid(current.state as GameState);
  } catch (error) {
    return fail(
      'corrupt',
      `存档未通过不变式校验：${error instanceof Error ? error.message : String(error)}`
    );
  }

  // 9. 深冻结
  return { ok: true, state: deepFreeze(current.state as GameState) };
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
