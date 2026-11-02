/**
 * core 全量类型（01-architecture §6.1 + GAME_DESIGN §6.3 + 05-backend-interactions 扩展字段）。
 * 实体类型复用数据层 schema 输出；本文件为纯类型，无运行时依赖，可在 Node 无头运行。
 */
import type { Balance, City, Faction, Officer } from '../data/schemas';

export type { Balance, City, Faction, Officer };

// ---------- 基础 ----------

export type Stat = number; // 0–100 或 1–100，随字段语义

export interface GameDate {
  year: number;
  month: number; // 1–12
}

export interface Rng {
  seed: number;
  counter: number;
  /** 独立随机流（05-backend-interactions §8.3：weather/battle/events 各自 fork），MVP 为空。 */
  forks: Record<string, number>;
}

// ---------- 军事 ----------

export type ArmyStance = 'march' | 'siege' | 'defend' | 'retreat';

export interface TroopMix {
  infantry: number;
  cavalry: number;
  archer: number;
  navy: number;
}

export interface QualityMix {
  rookie: number;
  veteran: number;
  elite: number;
}

export interface Army {
  id: string;
  factionId: string;
  leaderId: string;
  deputyIds: string[];
  troops: TroopMix;
  /** 全军统一质量分布；缺省按劲旅兼容旧档。 */
  quality?: QualityMix;
  food: number;
  morale: Stat;
  training: Stat;
  fromCityId: string;
  toCityId: string | null;
  daysLeft: number;
  stance: ArmyStance;
  /** 完整行军路线（含出发城与目标城）；驻防为空/缺省。旧档缺省时按出发城→目标城兜底。 */
  route?: string[];
  /** 战前阵法；缺省按 fish_scale。 */
  formation?: string;
  /** 已选战法，最多 maxTactics 个；缺省为空。 */
  tactics?: string[];
  /** 是否发起单挑；缺省 false。 */
  duel?: boolean;
  /** 战败后是否转入围城；缺省 false。 */
  siegeOnFailure?: boolean;
}

/** 战报是瞬时领域事件，不写存档；字段足够 UI 独立渲染。 */
export interface BattleReport {
  id: string;
  date: GameDate;
  cityId: string;
  cityName: string;
  attackerFactionId: string;
  attackerFactionName: string;
  defenderFactionId: string;
  defenderFactionName: string;
  attackerLeaderId: string;
  attackerLeaderName: string;
  defenderLeaderId: string | null;
  defenderLeaderName: string | null;
  attackerTroops: number;
  defenderTroops: number;
  attackerPower: number;
  defenderPower: number;
  attackerLosses: number;
  defenderLosses: number;
  attackerSurvivors: number;
  defenderSurvivors: number;
  randomRoll: number;
  winner: 'attacker' | 'defender';
  cityCaptured: boolean;
  formation: string;
  tactics: string[];
  duel: {
    winner: 'attacker' | 'defender';
    attackerScore: number;
    defenderScore: number;
  } | null;
  /** 单挑后的士气，供落盘更新军团/城池。 */
  attackerMorale: number;
  defenderMorale: number;
  capturedOfficerIds: string[];
  siegeLevel: number;
  lines: string[];
  /** P4-04a 诊断字段；旧战报可缺省。 */
  attackerQuality?: QualityMix;
  defenderQuality?: QualityMix;
  attackerMix?: TroopMix;
  defenderMix?: TroopMix;
  attackerEffectiveTroops?: number;
  defenderEffectiveTroops?: number;
  winChance?: number;
  captureChance?: number;
  captureRoll?: number;
  outcome?: 'captured' | 'repelled' | 'siege' | 'retreat';
  stages?: BattleStageReport[];
}

export interface BattleStageReport {
  round: number;
  attackerLosses: number;
  defenderLosses: number;
  attackerMorale: number;
  defenderMorale: number;
  note: string;
}

// ---------- 政策 / 条约 ----------

export interface PolicyState {
  id: string;
  factionId: string;
  slot: number; // 0–2
  progress: number; // 0–100
  monthsLeft: number;
  active: boolean;
}

export type TreatyType = 'alliance' | 'truce' | 'marriage' | 'vassal';

export interface Treaty {
  id: string;
  /** 主动方；称臣条约中为称臣方。 */
  a: string;
  /** 目标方；称臣条约中为宗主方。 */
  b: string;
  type: TreatyType;
  monthsLeft: number;
}

/** 外交动作（P2-05）：送礼/同盟/停战/联姻/称臣/劝降/借兵/离间/宣战。 */
export type DiploAction =
  | 'gift'
  | 'alliance'
  | 'truce'
  | 'marriage'
  | 'vassal'
  | 'persuade'
  | 'borrow'
  | 'intrigue'
  | 'declare_war';

export interface DiploOffer {
  /** 送礼金额；缺省取 balance.diplomacy.giftGold。 */
  gold?: number;
  /** 离间目标武将。 */
  officerId?: string;
}

// ---------- 事件 / 日志 ----------

export interface PendingEvent {
  id: string;
  eventId: string;
  due: GameDate;
  payload?: Record<string, unknown>;
}

export interface LogEntry {
  turn: number;
  text: string;
}

// ---------- 扩展系统预留（05 文档 §8.2 / §9.2，MVP 只建字段与空实现） ----------

export interface WeatherState {
  regionId: string;
  weatherId: string;
  startedAt: GameDate;
  endsAt: GameDate;
  severity: 1 | 2 | 3;
}

export interface ItemStack {
  itemId: string;
  qty: number;
}

export interface Equipment {
  officerId: string;
  weapon?: string;
  horse?: string;
  treasure?: string;
  book?: string;
}

// ---------- 剧本 ----------

export interface Scenario {
  id: string;
  name: string;
  startDate: GameDate;
  playerFactionId: string;
}

// ---------- 人事动态状态（P2-01） ----------

export interface OfficerCareer {
  idleMonths: number;
  rewardCount: number;
  officeId: string | null;
}

export interface Captive {
  officerId: string;
  holderFactionId: string;
  cityId: string;
  originalFactionId: string | null;
  capturedAt: GameDate;
}

export interface PersonnelState {
  officers: Record<string, OfficerCareer>;
  captives: Captive[];
}

// ---------- GameState（单一权威状态，只存事实） ----------

export interface GameState {
  version: 2;
  date: GameDate;
  playerFactionId: string;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  officers: Record<string, Officer>;
  armies: Record<string, Army>;
  policies: PolicyState[];
  treaties: Treaty[];
  relations: Record<string, number>; // "A|B" -> -100..100
  pendingEvents: PendingEvent[];
  flags: Record<string, number>;
  log: LogEntry[];
  rng: Rng;
  weatherByRegion: Record<string, WeatherState>; // MVP 空
  inventories: Record<string, ItemStack[]>; // factionId -> 仓库，MVP 空
  equipment: Record<string, Equipment>; // officerId -> 装备，MVP 空
  personnel: PersonnelState; // 人事动态：职业状态与俘虏（P2-01）
}

// ---------- 命令与结果（01-architecture §7、§11） ----------

/** 城池内政指令 ID，直接取自 balance.json，避免代码与配置两处维护枚举。 */
export type DevelopAction = keyof Balance['cityAction']['actions'];

export type ErrorCode =
  | 'E_NOT_OWNER'
  | 'E_CITY_NOT_ADJACENT'
  | 'E_NO_RESOURCE'
  | 'E_ALREADY_ACTED'
  | 'E_SLOT_OCCUPIED'
  | 'E_PREREQUISITE'
  | 'E_INVALID_TARGET'
  | 'E_ARMY_EMPTY'
  | 'E_SAVE_VERSION'
  | 'E_UNKNOWN_COMMAND'
  | 'E_GAME_OVER'
  | 'E_INTERNAL';

/**
 * 职务引用（P2-02）：中央官职槽由势力持有，太守槽由城池持有。
 * 只描述“哪个槽”，不携带持有人，避免与 officer.cityId 双写。
 */
export type PostRef = { kind: 'office'; officeId: string } | { kind: 'governor'; cityId: string };

/** 瞬时领域事件（02-module-spec §5.2）：只读、不写存档。 */
export type DomainEvent =
  | { type: 'city.developed'; cityId: string; action: DevelopAction; delta: number }
  | { type: 'turn.ended'; date: GameDate }
  | { type: 'battle.finished'; report: BattleReport }
  | { type: 'city.captured'; cityId: string; fromFactionId: string; toFactionId: string }
  | { type: 'faction.eliminated'; factionId: string }
  | {
      type: 'batch.completed';
      scope: 'develop' | 'governors';
      done: number;
      skipped: number;
    }
  | { type: 'officer.recruited'; officerId: string; factionId: string }
  | { type: 'officer.discovered'; officerId: string; cityId: string; factionId: string }
  | { type: 'officer.left'; officerId: string; factionId: string }
  | { type: 'officer.betrayed'; officerId: string; factionId: string }
  | { type: 'officer.released'; officerId: string; factionId: string }
  | { type: 'officer.executed'; officerId: string; factionId: string }
  | { type: 'officer.appointed'; officerId: string; factionId: string; post: PostRef }
  | { type: 'officer.dismissed'; officerId: string; factionId: string; post: PostRef }
  | {
      type: 'diplomacy.replied';
      target: string;
      action: DiploAction;
      accepted: boolean;
    }
  | { type: 'policy.enacted'; policyId: string; slot: number }
  | { type: 'policy.repealed'; policyId: string; slot: number }
  | { type: 'policy.completed'; policyId: string; slot: number }
  | { type: 'policy.arrears'; policyId: string; slot: number }
  | { type: 'event.show'; eventId: string }
  | { type: 'event.resolved'; eventId: string; optionId: string }
  | {
      type: 'event.fallback';
      eventId: string;
      fallbackEventId: string;
    }
  | {
      type: 'intel.gained';
      target: string;
      cityId: string;
      level: number;
    }
  | { type: 'intel.exposed'; target: string; officerId: string }
  | { type: 'intel.expired'; target: string; level: number }
  | { type: 'ruler.died'; factionId: string; officerId: string; age: number }
  | {
      type: 'ruler.succeeded';
      factionId: string;
      oldRulerId: string;
      newRulerId: string;
    }
  | { type: 'faction.split'; factionId: string }
  | {
      type: 'history.anchor';
      anchorId: string;
      factionId: string;
      status: 'active' | 'broken';
    }
  | { type: 'diplomacy.declared'; actor: string; target: string }
  | { type: 'treaty.expired'; treatyId: string; treatyType: TreatyType; a: string; b: string }
  | {
      type: 'treaty.broken';
      treatyId: string;
      treatyType: TreatyType;
      a: string;
      b: string;
      by: string;
    };

/** 历史惯性档位（P1-10c）：关闭 / 弱 / 中 / 强，默认中，写入 flags。 */
export type HistoryInertiaLevel = 'off' | 'weak' | 'medium' | 'strong';

export type Command =
  | { type: 'city.develop'; cityId: string; action: DevelopAction; officerId?: string }
  | { type: 'city.batchDevelop'; action: DevelopAction }
  | { type: 'turn.end' }
  | { type: 'settings.historyInertia'; level: HistoryInertiaLevel }
  | { type: 'settings.ai'; enabled: boolean }
  | {
      type: 'army.create';
      cityId: string;
      leaderId: string;
      deputyIds?: string[];
      troops: TroopMix;
      food: number;
    }
  | { type: 'army.march'; armyId: string; targetCityId: string }
  | { type: 'army.retreat'; armyId: string }
  | { type: 'army.resupply'; armyId: string; cityId: string; food: number }
  | {
      type: 'army.orders';
      armyId: string;
      formation: string;
      tactics: string[];
      duel: boolean;
      siegeOnFailure: boolean;
    }
  | { type: 'army.disband'; armyId: string }
  | { type: 'personnel.recruit'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.searchTalent'; cityId: string; officerId?: string }
  | { type: 'personnel.reward'; officerId: string; cityId: string }
  | { type: 'personnel.persuade'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.release'; officerId: string }
  | { type: 'personnel.execute'; officerId: string }
  | { type: 'personnel.appoint'; officerId: string; post: PostRef }
  | { type: 'personnel.appointGovernors' }
  | { type: 'personnel.dismiss'; officerId: string }
  | {
      type: 'diplomacy.action';
      targetFactionId: string;
      action: DiploAction;
      offer?: DiploOffer;
    }
  | { type: 'policy.enact'; policyId: string; slot: number; replace?: boolean }
  | { type: 'policy.repeal'; policyId: string }
  | { type: 'event.choose'; eventId: string; optionId: string }
  | { type: 'ai.run' }
  | {
      type: 'intel.recon';
      targetFactionId: string;
      targetCityId: string;
      mode: 'recon' | 'infiltrate';
      officerId: string;
      gold?: number;
    }
  | { type: 'succession.setHeir'; officerId: string | null };

export type CommandResult =
  | { ok: true; state: GameState; events: DomainEvent[] }
  | { ok: false; code: ErrorCode; message: string; details?: Record<string, unknown> };

/** 命令上下文：随机数只从 state.rng 派生，不在这里放第二个随机源。 */
export interface CommandContext {
  actorFactionId: string;
  balance: Balance;
}
