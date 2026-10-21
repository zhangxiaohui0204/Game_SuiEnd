/**
 * 应用层状态（P1，01-architecture §6.3）。
 * 职责只有三件事：保存 GameState 与 UI 状态、把命令转发给 core、按 selector 供组件订阅。
 * 这里不实现任何游戏规则；所有修改都必须经过 commands.execute。
 */
import { create } from 'zustand';
import { can as canCommand, execute, type Availability } from '../../core/commands';
import { initGame } from '../../core/state';
import type { Command, CommandResult, GameState, Scenario } from '../../core/types';
import type { GameData, MapData } from '../../data/schemas';
import { loadGameData } from '../../data/loader';
import { loadMapData } from '../../data/mapLoader';
import { SUI_617_SCENARIO } from '../../data/scenario';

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
}

export function createUiState(): UiState {
  return { activePanel: 'map', selectedCityId: null };
}

export interface GameStore {
  status: LoadStatus;
  error: string | null;
  data: GameData | null;
  map: MapData | null;
  game: GameState | null;
  ui: UiState;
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
}

export const useGameStore = create<GameStore>((set, get) => ({
  status: 'idle',
  error: null,
  data: null,
  map: null,
  game: null,
  ui: createUiState(),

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
      const scenario = options.scenario ?? SUI_617_SCENARIO;
      const game = initGame(data, scenario, options.seed ?? DEFAULT_SEED);
      set({ game, ui: createUiState() });
      return true;
    } catch (error) {
      // 数据与剧本不匹配时 fail-closed：不留下半初始化状态。
      set({
        status: 'error',
        error: error instanceof Error ? error.message : '开局初始化失败',
        game: null,
        ui: createUiState()
      });
      return false;
    }
  },

  dispatch: (command) => {
    const { game, data } = get();
    if (!game || !data) {
      return { ok: false, code: 'E_INTERNAL', message: '游戏尚未开始' };
    }
    const result = execute(game, command, {
      actorFactionId: game.playerFactionId,
      balance: data.balance
    });
    if (result.ok) {
      set({ game: result.state });
    }
    return result;
  },

  can: (command) => {
    const { game, data } = get();
    if (!game || !data) {
      return { ok: false, code: 'E_INTERNAL', message: '游戏尚未开始' };
    }
    try {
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

  leaveGame: () => set({ game: null, ui: createUiState() })
}));
