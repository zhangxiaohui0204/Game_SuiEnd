import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import mapJson from '../../../public/data/map.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const map = validateMapData(mapJson, data.cities);

function resetStore(): void {
  useGameStore.setState({
    status: 'idle',
    error: null,
    data: null,
    map: null,
    game: null,
    ui: createUiState()
  });
}

function readyStore(): void {
  useGameStore.setState({ status: 'ready', data, map, error: null });
}

function stubFetch(status = 200): void {
  const files: Record<string, unknown> = {
    '/data/cities.json': citiesJson,
    '/data/factions.json': factionsJson,
    '/data/officers.json': officersJson,
    '/data/balance.json': balanceJson,
    '/data/map.json': mapJson
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, '');
    const body = files[path];
    if (status !== 200 || body === undefined) {
      return new Response('{}', { status: status === 200 ? 404 : status });
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
}

beforeEach(() => {
  resetStore();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bootstrap', () => {
  it('加载数据与地图后进入 ready', async () => {
    stubFetch();
    await useGameStore.getState().bootstrap();

    const state = useGameStore.getState();
    expect(state.status).toBe('ready');
    expect(state.data?.cities).toHaveLength(5);
    expect(state.map ? Object.keys(state.map.cities).length : 0).toBe(5);
    expect(state.error).toBeNull();
  });

  it('宿主返回 500 时进入 error 并保留可读原因', async () => {
    stubFetch(500);
    await useGameStore.getState().bootstrap();

    const state = useGameStore.getState();
    expect(state.status).toBe('error');
    expect(state.error).toContain('加载失败');
    expect(state.data).toBeNull();
  });
});

describe('startNewGame', () => {
  it('数据未加载时返回 false', () => {
    expect(useGameStore.getState().startNewGame()).toBe(false);
    expect(useGameStore.getState().game).toBeNull();
  });

  it('数据就绪后用固定种子初始化 617 正月', () => {
    readyStore();
    expect(useGameStore.getState().startNewGame({ seed: 7 })).toBe(true);

    const game = useGameStore.getState().game;
    expect(game?.date).toEqual({ year: 617, month: 1 });
    expect(game?.playerFactionId).toBe('tang');
    expect(game?.rng.counter).toBe(0);
  });

  it('剧本引用不存在的势力时 fail-closed', () => {
    readyStore();
    const badScenario = { ...SUI_617_SCENARIO, playerFactionId: 'ghost' };
    expect(useGameStore.getState().startNewGame({ scenario: badScenario })).toBe(false);
    expect(useGameStore.getState().game).toBeNull();
    expect(useGameStore.getState().status).toBe('error');
  });
});

describe('dispatch / can', () => {
  it('未开局时返回 E_INTERNAL', () => {
    readyStore();
    const result = useGameStore.getState().dispatch({ type: 'turn.end' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_INTERNAL');
    }
  });

  it('turn.end 推进月份并更新 store', () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });

    const result = useGameStore.getState().dispatch({ type: 'turn.end' });
    expect(result.ok).toBe(true);
    expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 2 });
  });

  it('city.develop 成功后 can 返回 E_ALREADY_ACTED', () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });

    const command = { type: 'city.develop', cityId: 'taiyuan', action: 'reclaim' } as const;
    expect(useGameStore.getState().can(command)).toEqual({ ok: true });

    const result = useGameStore.getState().dispatch(command);
    expect(result.ok).toBe(true);
    expect(useGameStore.getState().game?.flags['city.acted.taiyuan']).toBe(61701);

    const availability = useGameStore.getState().can(command);
    expect(availability.ok).toBe(false);
    if (!availability.ok) {
      expect(availability.code).toBe('E_ALREADY_ACTED');
    }
  });

  it('非法命令不改状态', () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    const before = JSON.stringify(useGameStore.getState().game);

    const result = useGameStore.getState().dispatch({
      type: 'city.develop',
      cityId: 'luoyang',
      action: 'reclaim'
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(useGameStore.getState().game)).toBe(before);
  });
});

describe('UI 状态', () => {
  beforeEach(() => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
  });

  it('selectCity 只接受已存在的城池', () => {
    useGameStore.getState().selectCity('ghost');
    expect(useGameStore.getState().ui.selectedCityId).toBeNull();

    useGameStore.getState().selectCity('luoyang');
    expect(useGameStore.getState().ui.selectedCityId).toBe('luoyang');
    expect(useGameStore.getState().ui.activePanel).toBe('city');
  });

  it('深链指向不存在的城池时清空旧选中', () => {
    useGameStore.getState().selectCity('luoyang');
    useGameStore.getState().selectCity('ghost');
    expect(useGameStore.getState().ui).toEqual(createUiState());
  });

  it('原型链键名不会被当作城池', () => {
    useGameStore.getState().selectCity('luoyang');
    useGameStore.getState().selectCity('__proto__');
    expect(useGameStore.getState().ui).toEqual(createUiState());
  });

  it('closeCityPanel 回到地图页', () => {
    useGameStore.getState().selectCity('luoyang');
    useGameStore.getState().closeCityPanel();
    expect(useGameStore.getState().ui).toEqual(createUiState());
  });

  it('leaveGame 清空对局但保留已加载数据', () => {
    useGameStore.getState().leaveGame();
    expect(useGameStore.getState().game).toBeNull();
    expect(useGameStore.getState().data).not.toBeNull();
  });
});
