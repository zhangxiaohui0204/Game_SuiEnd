/**
 * 应用层状态（P1，01-architecture §6.3）。
 * 职责只有三件事：保存 GameState 与 UI 状态、把命令转发给 core、按 selector 供组件订阅。
 * 这里不实现任何游戏规则；所有修改都必须经过 commands.execute。
 */
import { create } from 'zustand';
import {
  can as canCommand,
  DEFAULT_HISTORY_INERTIA,
  execute,
  type Availability
} from '../../core/commands';
import {
  buildSaveMeta,
  deserializeSave,
  serializeSave,
  type SaveFailureKind,
  type SaveMeta
} from '../../core/save';
import { deriveOutcome, outcomeHoldMessage, type Outcome } from '../../core/outcome';
import { initGame } from '../../core/state';
import type { Command, CommandResult, GameState, Scenario } from '../../core/types';
import type { GameData, MapData } from '../../data/schemas';
import { loadGameData } from '../../data/loader';
import { loadMapData } from '../../data/mapLoader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import { clearPortraitCache } from '../personnel/portraitCache';
import { clearBackgroundFailures } from '../background/backgroundProvider';
import {
  deleteSlot,
  listSlots,
  readSlot,
  writeSlot,
  type SaveSlot,
  type SlotEntry
} from '../save/saveApi';

export const DEFAULT_SEED = 42;

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ActivePanel = 'map' | 'city';

export interface UiState {
  activePanel: ActivePanel;
  selectedCityId: string | null;
}

export interface StartOptions {
  seed?: number;
  scenario?: Scenario;
  /** P5-03/F5：势力选择只在开局时覆盖剧本，不写进 GameState 之外的任何地方。 */
  playerFactionId?: string;
  /** P5-04：势力 AI 开关，缺省开启；关闭仅用于调试/对照，正式对局不应关闭。 */
  aiEnabled?: boolean;
}

/** 选槽/存读档结果；读档失败时透出失败种类，供主菜单做差异化提示。 */
export type SlotActionResult =
  { ok: true } | { ok: false; message: string; kind?: SaveFailureKind };

export function createUiState(): UiState {
  return { activePanel: 'map', selectedCityId: null };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** 终局闸门的失败结果；形状同时满足 CommandResult 与 Availability 的失败分支。 */
type GameOverResult = { ok: false; code: 'E_GAME_OVER'; message: string };

/**
 * 终局封盘（P4-13 §3.4）：结局是 `cities` 的派生事实，不写状态，只在唯一写入口前拦截。
 * dispatch 与 can 共用同一结果，保证"按钮灰掉的原因"与"执行被拒的原因"一致。
 */
function gameOverResult(outcome: Outcome | null): GameOverResult | null {
  if (outcome === null) {
    return null;
  }
  return { ok: false, code: 'E_GAME_OVER', message: outcomeHoldMessage(outcome) };
}

/** 存档写入串行化：自动存档与手动存档并发时，避免旧状态后落盘覆盖新状态。 */
let saveChain: Promise<unknown> = Promise.resolve();
/** 列表请求序号：只接受最后一次发出的响应，避免旧列表覆盖删除后的新列表。 */
let saveListSeq = 0;

export interface GameStore {
  status: LoadStatus;
  error: string | null;
  data: GameData | null;
  map: MapData | null;
  game: GameState | null;
  ui: UiState;
  /** 存档槽位列表与加载状态（主菜单使用）。 */
  saveSlots: SlotEntry[] | null;
  savesStatus: LoadStatus;
  saveError: string | null;
  /** 活跃槽只存在内存中，不写 GameState。 */
  activeSlot: SaveSlot | null;
  scenarioId: string;
  /** 已游玩时长基线（读档携带）与会话起点。 */
  playtimeBase: number;
  sessionStartedAt: number | null;
  saveCreatedAt: string | null;
  /** 自上次成功存档后是否有未落盘的改动；仅内存状态，不写入存档。 */
  dirty: boolean;
  /** 加载数据与地图；StrictMode 下重复调用只执行一次。 */
  bootstrap: () => Promise<void>;
  /** 用当前数据开新局；数据未就绪时返回 false。 */
  startNewGame: (options?: StartOptions) => boolean;
  /** 唯一写入口：命令成功后替换 game。 */
  dispatch: (command: Command) => CommandResult;
  /** 只读可用性查询，供按钮禁用原因使用。 */
  can: (command: Command) => Availability;
  selectCity: (cityId: string | null) => void;
  closeCityPanel: () => void;
  /** 返回主菜单：清空进行中的对局，保留已加载的数据。 */
  leaveGame: () => void;
  /** 拉取 3 槽位摘要；失败只影响主菜单，不清空已加载数据。 */
  refreshSaves: () => Promise<void>;
  /** 进入槽位：有档读档，空槽开新局并立即写入。 */
  enterSlot: (slot: SaveSlot, options?: StartOptions) => Promise<SlotActionResult>;
  /** 手动/自动存档：始终写活跃槽。 */
  saveActiveSlot: () => Promise<SlotActionResult>;
  /** 删除槽位；仅主菜单（未开局）允许。 */
  deleteSaveSlot: (slot: SaveSlot) => Promise<SlotActionResult>;
}

export const useGameStore = create<GameStore>((set, get) => ({
  status: 'idle',
  error: null,
  data: null,
  map: null,
  game: null,
  ui: createUiState(),
  saveSlots: null,
  savesStatus: 'idle',
  saveError: null,
  activeSlot: null,
  scenarioId: SUI_617_SCENARIO.id,
  playtimeBase: 0,
  sessionStartedAt: null,
  saveCreatedAt: null,
  dirty: false,

  bootstrap: async () => {
    const { status } = get();
    if (status === 'loading' || status === 'ready') {
      return;
    }
    set({ status: 'loading', error: null });
    try {
      const data = await loadGameData();
      const map = await loadMapData(data.cities);
      set({ data, map, status: 'ready', error: null });
    } catch (error) {
      set({
        status: 'error',
        error: error instanceof Error ? error.message : '数据加载失败',
        data: null,
        map: null
      });
    }
  },

  startNewGame: (options = {}) => {
    const { data } = get();
    if (!data) {
      return false;
    }
    try {
      const base = options.scenario ?? SUI_617_SCENARIO;
      // 势力选择只改剧本的 playerFactionId；未指定时沿用剧本默认（唐）。
      const scenario =
        options.playerFactionId === undefined || options.playerFactionId === base.playerFactionId
          ? base
          : { ...base, playerFactionId: options.playerFactionId };
      // 换局：清空立绘缓存，避免上一局的立绘残留到新局；背景图一并复位失败记录。
      clearPortraitCache();
      clearBackgroundFailures();
      const initial = initGame(data, scenario, options.seed ?? DEFAULT_SEED);
      // 开局设置写入 flags，保证新局存档也携带；两个开关互相独立，任一失败只回退它自己。
      const ctx = { actorFactionId: initial.playerFactionId, balance: data.balance };
      const withInertia = execute(
        initial,
        { type: 'settings.historyInertia', level: DEFAULT_HISTORY_INERTIA },
        ctx
      );
      const beforeAi = withInertia.ok ? withInertia.state : initial;
      // P5-04：势力 AI 必须在真实对局里开启，否则除玩家外无人行动（此前只在模拟器里跑）。
      const withAi = execute(
        beforeAi,
        { type: 'settings.ai', enabled: options.aiEnabled ?? true },
        ctx
      );
      const game = withAi.ok ? withAi.state : beforeAi;
      set({
        game,
        ui: createUiState(),
        activeSlot: null,
        scenarioId: scenario.id,
        playtimeBase: 0,
        sessionStartedAt: Date.now(),
        saveCreatedAt: null,
        saveError: null,
        dirty: false
      });
      return true;
    } catch (error) {
      // 数据与剧本不匹配时 fail-closed：不留下半初始化状态。
      set({
        status: 'error',
        error: error instanceof Error ? error.message : '开局初始化失败',
        game: null,
        ui: createUiState(),
        activeSlot: null,
        dirty: false
      });
      return false;
    }
  },

  dispatch: (command) => {
    const { game, data } = get();
    if (!game || !data) {
      return { ok: false, code: 'E_INTERNAL', message: '游戏尚未开始' };
    }
    const over = gameOverResult(deriveOutcome(game));
    if (over !== null) {
      return over;
    }
    const result = execute(game, command, {
      actorFactionId: game.playerFactionId,
      balance: data.balance
    });
    if (result.ok) {
      // 任何成功的规则变更都可能影响存档内容，标记为未落盘。
      set({ game: result.state, dirty: true });
    }
    return result;
  },

  can: (command) => {
    const { game, data } = get();
    if (!game || !data) {
      return { ok: false, code: 'E_INTERNAL', message: '游戏尚未开始' };
    }
    try {
      // 闸门放在 try 内：can 在渲染路径上调用，任何异常都必须转成结果而不是抛出。
      const over = gameOverResult(deriveOutcome(game));
      if (over !== null) {
        return over;
      }
      return canCommand(game, command, {
        actorFactionId: game.playerFactionId,
        balance: data.balance
      });
    } catch (error) {
      // can 在渲染路径上调用，必须返回结果而不是抛异常。
      return {
        ok: false,
        code: 'E_INTERNAL',
        message: error instanceof Error ? error.message : '可用性检查失败'
      };
    }
  },

  selectCity: (cityId) => {
    const { game } = get();
    if (cityId !== null) {
      // 用 hasOwnProperty 而不是直接下标：避免 #/city/__proto__ 命中原型链。
      const exists =
        game !== null &&
        Object.prototype.hasOwnProperty.call(game.cities, cityId) &&
        game.cities[cityId] !== undefined;
      if (!exists) {
        // 深链指向不存在的城池时清空选中，避免地址与详情不一致。
        set({ ui: createUiState() });
        return;
      }
    }
    set({
      ui: { activePanel: cityId === null ? 'map' : 'city', selectedCityId: cityId }
    });
  },

  closeCityPanel: () => set({ ui: createUiState() }),

  leaveGame: () =>
    set({
      game: null,
      ui: createUiState(),
      activeSlot: null,
      playtimeBase: 0,
      sessionStartedAt: null,
      saveCreatedAt: null,
      dirty: false
    }),

  refreshSaves: async () => {
    saveListSeq += 1;
    const seq = saveListSeq;
    set({ savesStatus: 'loading', saveError: null });
    try {
      const saveSlots = await listSlots();
      if (seq !== saveListSeq) {
        return;
      }
      set({ saveSlots, savesStatus: 'ready', saveError: null });
    } catch (error) {
      if (seq !== saveListSeq) {
        return;
      }
      set({ savesStatus: 'error', saveError: errorMessage(error, '读取存档列表失败') });
    }
  },

  enterSlot: async (slot, options = {}) => {
    const { data, saveSlots } = get();
    if (!data) {
      return { ok: false, message: '数据尚未加载完成' };
    }
    const entry = saveSlots?.find((item) => item.slot === slot);
    if (entry === undefined) {
      return { ok: false, message: '存档列表尚未加载，请刷新后重试' };
    }
    if (entry.exists && 'summaryMissing' in entry) {
      return { ok: false, message: '该槽位的摘要文件损坏，请删除后重开新局' };
    }

    if (entry.exists) {
      try {
        const raw = await readSlot(slot);
        const result = deserializeSave(raw, { balance: data.balance });
        if (!result.ok) {
          return { ok: false, message: `${result.code} · ${result.message}`, kind: result.kind };
        }
        const envelope = raw as { meta?: SaveMeta; createdAt?: string };
        // 读档：清空立绘缓存，避免上一局/上一时刻的立绘残留；背景图一并复位失败记录。
        clearPortraitCache();
        clearBackgroundFailures();
        set({
          game: result.state,
          ui: createUiState(),
          activeSlot: slot,
          scenarioId: envelope.meta?.scenarioId ?? SUI_617_SCENARIO.id,
          playtimeBase: envelope.meta?.playtimeSec ?? 0,
          sessionStartedAt: Date.now(),
          saveCreatedAt: typeof envelope.createdAt === 'string' ? envelope.createdAt : null,
          saveError: null,
          dirty: false
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: errorMessage(error, '读取存档失败') };
      }
    }

    // 空槽：先开新局，再立即写入，避免玩家开局后崩溃时丢档。
    if (!get().startNewGame(options)) {
      return { ok: false, message: get().error ?? '开局初始化失败' };
    }
    set({ activeSlot: slot });
    const saved = await get().saveActiveSlot();
    if (!saved.ok) {
      // 初始档写不进去就不进入对局，避免玩家玩了一局却无法落盘。
      get().leaveGame();
      return { ok: false, message: `初始存档写入失败：${saved.message}` };
    }
    return { ok: true };
  },

  saveActiveSlot: () => {
    const run = async (): Promise<SlotActionResult> => {
      const { game, activeSlot, scenarioId, playtimeBase, sessionStartedAt, saveCreatedAt } = get();
      if (!game) {
        return { ok: false, message: '当前没有进行中的对局' };
      }
      if (activeSlot === null) {
        return { ok: false, message: '未选择存档槽位' };
      }

      const now = Date.now();
      const elapsed = sessionStartedAt === null ? 0 : Math.max(0, (now - sessionStartedAt) / 1000);
      const playtimeSec = Math.max(0, Math.round(playtimeBase + elapsed));
      const timestamp = new Date(now).toISOString();
      const file = serializeSave(game, buildSaveMeta(game, scenarioId, playtimeSec, ''), timestamp);
      if (saveCreatedAt !== null) {
        file.createdAt = saveCreatedAt;
      }

      try {
        await writeSlot(activeSlot, file);
        // 写盘期间若又发生规则变更/换局，本次文件对应旧状态，不能清除 dirty。
        if (get().game === game) {
          set({
            playtimeBase: playtimeSec,
            sessionStartedAt: now,
            saveCreatedAt: file.createdAt,
            saveError: null,
            dirty: false
          });
        } else {
          set({ saveError: null });
        }
        return { ok: true };
      } catch (error) {
        const message = errorMessage(error, '写入存档失败');
        set({ saveError: message });
        return { ok: false, message };
      }
    };

    // 串行执行：即使上一次失败也不阻塞后续写入。
    const task = saveChain.then(run, run);
    saveChain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  },

  deleteSaveSlot: async (slot) => {
    if (get().game !== null) {
      return { ok: false, message: '对局进行中不能删除存档，请先返回主菜单' };
    }
    try {
      await deleteSlot(slot);
      if (get().activeSlot === slot) {
        set({ activeSlot: null });
      }
      await get().refreshSaves();
      return { ok: true };
    } catch (error) {
      const message = errorMessage(error, '删除存档失败');
      set({ saveError: message });
      return { ok: false, message };
    }
  }
}));
