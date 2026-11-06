import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_ENABLED_FLAG } from '../../core/ai';
import { HISTORY_INERTIA_FLAG, historyInertiaOf } from '../../core/commands';
import { buildSaveMeta, serializeSave } from '../../core/save';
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
    ui: createUiState(),
    saveSlots: null,
    savesStatus: 'idle',
    saveError: null,
    activeSlot: null,
    scenarioId: SUI_617_SCENARIO.id,
    playtimeBase: 0,
    sessionStartedAt: null,
    saveCreatedAt: null,
    dirty: false
  });
}

interface SaveFetchOptions {
  slots?: unknown[];
  full?: unknown;
  listStatus?: number;
  putStatus?: number;
  deleteStatus?: number;
}

/** 只实现存档端点；调用记录留在返回值里，便于断言方法与请求体。 */
function stubSaveFetch(options: SaveFetchOptions = {}) {
  let slots = options.slots ?? [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === '/api/saves' && method === 'GET') {
      if (options.listStatus !== undefined) {
        return new Response('{}', { status: options.listStatus });
      }
      return new Response(JSON.stringify({ slots }), { status: 200 });
    }
    if (url.startsWith('/api/saves/') && method === 'GET') {
      if (options.full === undefined) {
        return new Response('{}', { status: 404 });
      }
      return new Response(JSON.stringify(options.full), { status: 200 });
    }
    if (method === 'PUT') {
      return new Response(null, { status: options.putStatus ?? 204 });
    }
    if (method === 'DELETE') {
      const slot = url.slice('/api/saves/'.length);
      slots = (slots as Array<{ slot: string }>).map((item) =>
        item.slot === slot ? { slot, exists: false } : item
      );
      return new Response(null, { status: options.deleteStatus ?? 204 });
    }
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function emptySlots(): unknown[] {
  return [
    { slot: 'slot1', exists: false },
    { slot: 'slot2', exists: false },
    { slot: 'slot3', exists: false }
  ];
}

function saveFile(playtimeSec = 300) {
  const state = useGameStore.getState().game;
  if (state === null) {
    throw new Error('测试前必须先开局');
  }
  return serializeSave(
    state,
    buildSaveMeta(state, SUI_617_SCENARIO.id, playtimeSec, ''),
    '2026-10-22T08:00:00.000Z'
  );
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
    expect(state.data?.cities).toHaveLength(40);
    expect(state.map ? Object.keys(state.map.cities).length : 0).toBe(40);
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

  it('开局默认写入势力 AI 开关与历史惯性（P5-04）', () => {
    readyStore();
    expect(useGameStore.getState().startNewGame({ seed: 42 })).toBe(true);
    const flags = useGameStore.getState().game?.flags ?? {};
    // AI 默认开启：关掉它等于对局里除玩家外无人行动，属调试口而非常规选项。
    expect(flags[AI_ENABLED_FLAG]).toBe(1);
    expect(flags['settings.historyInertia']).toBe(2);

    // 显式关闭用于对照实验。
    readyStore();
    expect(useGameStore.getState().startNewGame({ seed: 42, aiEnabled: false })).toBe(true);
    expect(useGameStore.getState().game?.flags[AI_ENABLED_FLAG]).toBe(0);
  });

  it('默认开局后结束回合，非玩家势力会真的行动（原缺陷回归）', () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    const before = useGameStore.getState().game;
    expect(before).not.toBeNull();
    if (before === null) {
      return;
    }
    const beforeNonPlayerGarrison = Object.values(before.cities)
      .filter((city) => city.factionId !== 'tang')
      .reduce((sum, city) => sum + city.garrison, 0);

    for (let index = 0; index < 3; index += 1) {
      expect(useGameStore.getState().dispatch({ type: 'turn.end' }).ok).toBe(true);
    }

    const after = useGameStore.getState().game;
    expect(after).not.toBeNull();
    if (after === null) {
      return;
    }
    const afterNonPlayerGarrison = Object.values(after.cities)
      .filter((city) => city.factionId !== 'tang')
      .reduce((sum, city) => sum + city.garrison, 0);

    // 旧行为：`settings.ai.enabled` 无人写入，敌方 3 个月兵力分毫不动、军团恒为空。
    const aiActed =
      afterNonPlayerGarrison !== beforeNonPlayerGarrison ||
      Object.values(after.armies).some((army) => army.factionId !== 'tang');
    expect(aiActed).toBe(true);
  });

  it('playerFactionId 覆盖剧本势力，缺省仍为唐', () => {
    readyStore();
    expect(useGameStore.getState().startNewGame({ seed: 7, playerFactionId: 'xia' })).toBe(true);
    expect(useGameStore.getState().game?.playerFactionId).toBe('xia');
    expect(useGameStore.getState().scenarioId).toBe(SUI_617_SCENARIO.id);

    expect(useGameStore.getState().startNewGame({ seed: 7 })).toBe(true);
    expect(useGameStore.getState().game?.playerFactionId).toBe('tang');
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

  it('leaveGame 清空对局与活跃槽但保留已加载数据', () => {
    useGameStore.setState({ activeSlot: 'slot1' });
    useGameStore.getState().leaveGame();
    expect(useGameStore.getState().game).toBeNull();
    expect(useGameStore.getState().activeSlot).toBeNull();
    expect(useGameStore.getState().data).not.toBeNull();
  });
});

describe('历史惯性设置', () => {
  it('新局默认写入“中”，可改为“强”并随状态保存', () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });

    expect(useGameStore.getState().game?.flags[HISTORY_INERTIA_FLAG]).toBe(2);

    const result = useGameStore.getState().dispatch({
      type: 'settings.historyInertia',
      level: 'strong'
    });
    expect(result.ok).toBe(true);
    const game = useGameStore.getState().game;
    expect(game?.flags[HISTORY_INERTIA_FLAG]).toBe(3);
    expect(game ? historyInertiaOf(game) : null).toBe('strong');
    expect(useGameStore.getState().can({ type: 'settings.historyInertia', level: 'off' })).toEqual({
      ok: true
    });
  });
});

describe('选槽与存读档', () => {
  it('空槽开新局并立即写入活跃槽', async () => {
    readyStore();
    const fetchMock = stubSaveFetch({ slots: emptySlots() });
    await useGameStore.getState().refreshSaves();

    const result = await useGameStore.getState().enterSlot('slot1', { seed: 42 });
    expect(result.ok).toBe(true);

    const state = useGameStore.getState();
    expect(state.game).not.toBeNull();
    expect(state.activeSlot).toBe('slot1');
    expect(state.game?.date).toEqual({ year: 617, month: 1 });
    expect(state.game?.flags[HISTORY_INERTIA_FLAG]).toBe(2);

    const puts = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PUT'
    );
    expect(puts).toHaveLength(1);
    const body = JSON.parse(String((puts[0][1] as RequestInit).body)) as {
      meta: { factionId: string; playtimeSec: number };
      checksum: string;
      state: { date: { year: number; month: number } };
    };
    expect(body.meta.factionId).toBe('tang');
    expect(body.meta.playtimeSec).toBeLessThan(5);
    expect(body.checksum).toMatch(/^[0-9a-f]{8}$/);
    expect(body.state.date).toEqual({ year: 617, month: 1 });
  });

  it('有档槽读档后恢复状态、重置 UI 并沿用游玩时长', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    useGameStore.getState().dispatch({ type: 'turn.end' });
    const file = saveFile(300);

    stubSaveFetch({
      slots: [
        {
          slot: 'slot1',
          exists: true,
          summary: {
            format: file.format,
            version: file.version,
            updatedAt: file.updatedAt,
            meta: file.meta
          }
        },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ],
      full: file
    });
    await useGameStore.getState().refreshSaves();
    useGameStore.setState({ ui: { activePanel: 'city', selectedCityId: 'taiyuan' } });

    const result = await useGameStore.getState().enterSlot('slot1');
    expect(result.ok).toBe(true);

    const state = useGameStore.getState();
    expect(state.game?.date).toEqual({ year: 617, month: 2 });
    expect(state.ui).toEqual(createUiState());
    expect(state.activeSlot).toBe('slot1');
    expect(state.playtimeBase).toBe(300);
    expect(Object.isFrozen(state.game)).toBe(true);
  });

  it('损坏存档 fail-closed，不留下半初始化对局', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    const file = saveFile();
    stubSaveFetch({
      slots: [
        {
          slot: 'slot1',
          exists: true,
          summary: {
            format: file.format,
            version: file.version,
            updatedAt: file.updatedAt,
            meta: file.meta
          }
        }
      ],
      full: { ...file, checksum: '00000000' }
    });
    await useGameStore.getState().refreshSaves();
    useGameStore.getState().leaveGame();

    const result = await useGameStore.getState().enterSlot('slot1');
    expect(result.ok).toBe(false);
    expect(useGameStore.getState().game).toBeNull();
  });

  it('摘要缺失时拒绝进入，提示删除后重开', async () => {
    readyStore();
    stubSaveFetch({
      slots: [
        { slot: 'slot1', exists: true, summaryMissing: true },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ]
    });
    await useGameStore.getState().refreshSaves();

    const result = await useGameStore.getState().enterSlot('slot1');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('摘要');
    }
    expect(useGameStore.getState().game).toBeNull();
  });

  it('未选活跃槽时手动存档返回失败；选中后写入并保留 createdAt', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });

    expect(await useGameStore.getState().saveActiveSlot()).toEqual({
      ok: false,
      message: '未选择存档槽位'
    });

    const fetchMock = stubSaveFetch({ slots: emptySlots() });
    await useGameStore.getState().refreshSaves();
    await useGameStore.getState().enterSlot('slot1', { seed: 42 });
    expect(await useGameStore.getState().saveActiveSlot()).toEqual({ ok: true });

    const puts = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PUT'
    );
    expect(puts).toHaveLength(2);
    const first = JSON.parse(String((puts[0][1] as RequestInit).body)) as { createdAt: string };
    const second = JSON.parse(String((puts[1][1] as RequestInit).body)) as { createdAt: string };
    expect(first.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(second.createdAt).toBe(first.createdAt);
  });

  it('成功命令标记 dirty，成功存档后清除', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    useGameStore.setState({ activeSlot: 'slot1' });
    stubSaveFetch();
    expect(useGameStore.getState().dirty).toBe(false);

    useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    expect(useGameStore.getState().dirty).toBe(true);

    expect(await useGameStore.getState().saveActiveSlot()).toEqual({ ok: true });
    expect(useGameStore.getState().dirty).toBe(false);
  });

  it('写入失败时保留对局并保持 dirty', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    useGameStore.setState({ activeSlot: 'slot1' });
    useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    stubSaveFetch({ putStatus: 500 });

    const result = await useGameStore.getState().saveActiveSlot();
    expect(result.ok).toBe(false);
    expect(useGameStore.getState().game).not.toBeNull();
    expect(useGameStore.getState().saveError).toContain('HTTP 500');
    expect(useGameStore.getState().dirty).toBe(true);
  });

  it('写盘期间发生新命令时保留 dirty', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    useGameStore.setState({ activeSlot: 'slot1' });
    useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });

    let resolvePut!: () => void;
    let onPutStarted!: () => void;
    const putStarted = new Promise<void>((resolve) => {
      onPutStarted = resolve;
    });
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        return new Promise<Response>((resolve) => {
          resolvePut = () => resolve(new Response(null, { status: 204 }));
          onPutStarted();
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const saving = useGameStore.getState().saveActiveSlot();
    await putStarted;
    useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'weak' });
    resolvePut();
    expect(await saving).toEqual({ ok: true });

    // 本次落盘的是旧状态，新命令仍未保存。
    expect(useGameStore.getState().dirty).toBe(true);
  });

  it('删除槽位仅主菜单可用，二次确认后刷新列表', async () => {
    readyStore();
    useGameStore.getState().startNewGame({ seed: 42 });
    expect(await useGameStore.getState().deleteSaveSlot('slot1')).toEqual({
      ok: false,
      message: '对局进行中不能删除存档，请先返回主菜单'
    });

    useGameStore.getState().leaveGame();
    const fetchMock = stubSaveFetch({
      slots: [
        { slot: 'slot1', exists: true, summaryMissing: true },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ]
    });
    await useGameStore.getState().refreshSaves();

    expect(await useGameStore.getState().deleteSaveSlot('slot1')).toEqual({ ok: true });
    const methods = fetchMock.mock.calls.map(([input, init]) => ({
      url: String(input),
      method: (init as RequestInit | undefined)?.method ?? 'GET'
    }));
    expect(methods).toContainEqual({ url: '/api/saves/slot1', method: 'DELETE' });
    expect(
      methods.filter((item) => item.url === '/api/saves' && item.method === 'GET').length
    ).toBe(2);
    expect(useGameStore.getState().saveSlots?.[0].exists).toBe(false);
  });

  it('列表读取失败只影响存档区', async () => {
    readyStore();
    stubSaveFetch({ listStatus: 500 });
    await useGameStore.getState().refreshSaves();

    const state = useGameStore.getState();
    expect(state.savesStatus).toBe('error');
    expect(state.saveError).toContain('HTTP 500');
    expect(state.data).not.toBeNull();
  });
});
