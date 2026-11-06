// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MainMenu from '../../app/menu/MainMenu';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { buildSaveMeta, fnv1a, serializeSave } from '../../core/save';
import { assertValid, initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import mapJson from '../../../public/data/map.json';

vi.mock('../../app/background/SceneBackground', () => ({
  default: ({ scene, context }: { scene: string; context?: { season?: string } }) => (
    <div data-testid="scene-background" data-scene={scene} data-season={context?.season ?? ''} />
  )
}));

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const map = validateMapData(mapJson, data.cities);

function emptySlots(): unknown[] {
  return [
    { slot: 'slot1', exists: false },
    { slot: 'slot2', exists: false },
    { slot: 'slot3', exists: false }
  ];
}

function occupiedSlot() {
  const state = initGame(data, SUI_617_SCENARIO, 42);
  const file = serializeSave(
    state,
    buildSaveMeta(state, SUI_617_SCENARIO.id, 300, ''),
    '2026-10-22T08:00:00.000Z'
  );
  return {
    file,
    entry: {
      slot: 'slot1',
      exists: true,
      summary: {
        format: file.format,
        version: file.version,
        updatedAt: file.updatedAt,
        meta: file.meta
      }
    }
  };
}

interface StubOptions {
  slots?: unknown[];
  full?: unknown;
  listStatus?: number;
  putStatus?: number;
}

function stubServer(options: StubOptions = {}) {
  let slots = options.slots ?? emptySlots();
  const calls: Array<{ url: string; method: string }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method });

    if (url === '/api/health') {
      return new Response(JSON.stringify({ app: 'sui-end', status: 'ok', version: '0.1.0' }), {
        status: 200
      });
    }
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
    if (method === 'DELETE') {
      const slot = url.slice('/api/saves/'.length);
      slots = (slots as Array<{ slot: string }>).map((item) =>
        item.slot === slot ? { slot, exists: false } : item
      );
      return new Response(null, { status: 204 });
    }
    if (method === 'PUT') {
      return new Response(null, { status: options.putStatus ?? 204 });
    }
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

beforeEach(() => {
  window.location.hash = '';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState(),
    saveSlots: null,
    savesStatus: 'idle',
    saveError: null,
    activeSlot: null,
    scenarioId: SUI_617_SCENARIO.id,
    playtimeBase: 0,
    sessionStartedAt: null,
    saveCreatedAt: null
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('势力选择（P5-03/F5）', () => {
  it('默认高亮唐，卡片数据由数据派生', async () => {
    stubServer({ slots: emptySlots() });
    render(<MainMenu />);

    const radios = await screen.findAllByRole('radio');
    expect(radios).toHaveLength(6);

    const tang = screen.getByRole('radio', { name: /唐/ });
    expect(tang.getAttribute('aria-checked')).toBe('true');
    expect(tang.textContent).toContain('李渊');
    expect(tang.textContent).toContain(
      `${data.cities.filter((c) => c.factionId === 'tang').length} 城`
    );
    expect(tang.textContent).toContain(
      `声望 ${data.factions.find((f) => f.id === 'tang')?.prestige}`
    );

    const xia = screen.getByRole('radio', { name: /夏/ });
    expect(xia.textContent).toContain('窦建德');
    expect(xia.textContent).toContain('4 城');
  });

  it('选「夏」后空槽开新局，playerFactionId 为 xia 且状态合法', async () => {
    const user = userEvent.setup();
    stubServer({ slots: emptySlots() });
    render(<MainMenu />);

    await user.click(await screen.findByRole('radio', { name: /夏/ }));
    expect(screen.getByRole('radio', { name: /夏/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /唐/ }).getAttribute('aria-checked')).toBe('false');

    await user.click(screen.getByRole('button', { name: '在槽位 1 开新局' }));

    await waitFor(() => expect(window.location.hash).toBe('#/game'));
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      throw new Error('开局失败');
    }
    expect(game.playerFactionId).toBe('xia');
    expect(game.date).toEqual({ year: 617, month: 1 });
    expect(() => assertValid(game)).not.toThrow();
  });

  it('未选势力时仍以唐开局', async () => {
    const user = userEvent.setup();
    stubServer({ slots: emptySlots() });
    render(<MainMenu />);

    await user.click(await screen.findByRole('button', { name: '在槽位 1 开新局' }));

    await waitFor(() => expect(useGameStore.getState().game).not.toBeNull());
    expect(useGameStore.getState().game?.playerFactionId).toBe('tang');
  });
});

describe('主菜单存档槽位', () => {
  it('渲染 3 张槽位卡，空槽可直接开新局并立即写入', async () => {
    const user = userEvent.setup();
    stubServer({ slots: emptySlots() });
    render(<MainMenu />);

    expect(await screen.findByText('宿主已连接')).toBeTruthy();
    expect(screen.getByText('城池')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('空槽位')).toHaveLength(3));

    await user.click(screen.getByRole('button', { name: '在槽位 1 开新局' }));

    await waitFor(() => expect(window.location.hash).toBe('#/game'));
    expect(useGameStore.getState().game).not.toBeNull();
    expect(useGameStore.getState().activeSlot).toBe('slot1');

    const put = vi
      .mocked(fetch)
      .mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT');
    expect(put).toBeDefined();
  });

  it('有档槽展示势力、日期与时长，继续后读档进游戏', async () => {
    const user = userEvent.setup();
    const { file, entry } = occupiedSlot();
    stubServer({
      slots: [entry, { slot: 'slot2', exists: false }, { slot: 'slot3', exists: false }],
      full: file
    });
    render(<MainMenu />);

    expect(await screen.findByText('已游玩 5 分钟')).toBeTruthy();
    expect(screen.getByText('617 年 1 月 · 第 1 回合')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '继续槽位 1' }));

    await waitFor(() => expect(window.location.hash).toBe('#/game'));
    expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 1 });
    expect(useGameStore.getState().ui).toEqual(createUiState());
  });

  it('摘要缺失的槽位需二次确认删除，删除后回到空槽', async () => {
    const user = userEvent.setup();
    stubServer({
      slots: [
        { slot: 'slot1', exists: true, summaryMissing: true },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ]
    });
    render(<MainMenu />);

    expect(await screen.findByText('摘要缺失')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '删除槽位 1' }));
    expect(screen.getByRole('button', { name: '确认删除槽位 1' })).toBeTruthy();
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')
    ).toBe(false);

    await user.click(screen.getByRole('button', { name: '确认删除槽位 1' }));
    await waitFor(() => expect(screen.queryByText('摘要缺失')).toBeNull());
    expect(screen.getAllByText('空槽位')).toHaveLength(3);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')
    ).toBe(true);
  });

  it('存档列表读取失败时展示错误并保留刷新入口', async () => {
    stubServer({ listStatus: 500 });
    render(<MainMenu />);

    expect(await screen.findByText(/HTTP 500/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '刷新存档' })).toBeTruthy();
  });

  it('数据未就绪时槽位按钮禁用', async () => {
    stubServer({ slots: emptySlots() });
    useGameStore.setState({ status: 'loading', data: null, map: null });
    render(<MainMenu />);

    await waitFor(() => expect(screen.getAllByRole('button', { name: /开新局/ })).toHaveLength(3));
    for (const button of screen.getAllByRole('button', { name: /开新局/ })) {
      expect(button).toHaveProperty('disabled', true);
    }
  });

  it('主菜单背景跟随最近存档的季节', async () => {
    const { entry } = occupiedSlot();
    const summerEntry = {
      ...entry,
      summary: {
        ...entry.summary,
        updatedAt: '2026-10-23T08:00:00.000Z',
        meta: {
          ...entry.summary.meta,
          date: { ...entry.summary.meta.date, month: 7 }
        }
      }
    };
    stubServer({ slots: [summerEntry] });
    render(<MainMenu />);

    await waitFor(() => {
      expect(screen.getByTestId('scene-background').getAttribute('data-season')).toBe('summer');
    });
    expect(screen.getByTestId('scene-background').getAttribute('data-scene')).toBe('main');
  });
});

describe('存档版本与损坏档（P4-06）', () => {
  it('摘要版本高于当前时禁用继续并给出升级提示', async () => {
    const { file, entry } = occupiedSlot();
    stubServer({
      slots: [
        { ...entry, summary: { ...entry.summary, version: file.version + 1 } },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ],
      full: file
    });
    render(<MainMenu />);

    expect(await screen.findByText(/高于当前游戏支持的/)).toBeTruthy();
    const resume = screen.getByRole('button', { name: '继续槽位 1' });
    expect(resume).toHaveProperty('disabled', true);
    expect(resume.getAttribute('title')).toContain('存档版本高于当前游戏支持的');
  });

  it('校验和不符的存档在卡片内联提示损坏，删除后可重开', async () => {
    const user = userEvent.setup();
    const { file, entry } = occupiedSlot();
    stubServer({
      slots: [entry, { slot: 'slot2', exists: false }, { slot: 'slot3', exists: false }],
      full: { ...file, checksum: 'deadbeef' }
    });
    render(<MainMenu />);

    await user.click(await screen.findByRole('button', { name: '继续槽位 1' }));

    const warning = await screen.findByText(/存档损坏/);
    expect(warning.textContent).toContain('可删除后重开新局');
    expect(warning.textContent).toContain('校验和');

    await user.click(screen.getByRole('button', { name: '删除槽位 1' }));
    await user.click(screen.getByRole('button', { name: '确认删除槽位 1' }));

    await waitFor(() => expect(screen.queryByText(/存档损坏/)).toBeNull());
    expect(screen.getAllByText('空槽位')).toHaveLength(3);
  });

  it('版本过高的存档读档失败时按 too-new 文案提示', async () => {
    const user = userEvent.setup();
    const { file, entry } = occupiedSlot();
    // 包络与内层版本必须同时高于当前版本并重算校验和，才会走到"版本过高"分支。
    const future = JSON.parse(JSON.stringify(file)) as {
      version: number;
      meta: unknown;
      state: { version: number };
      checksum: string;
    };
    future.version = file.version + 1;
    future.state.version = file.version + 1;
    future.checksum = fnv1a(JSON.stringify({ meta: future.meta, state: future.state }));
    stubServer({
      slots: [
        { ...entry, summary: { ...entry.summary, version: file.version } },
        { slot: 'slot2', exists: false },
        { slot: 'slot3', exists: false }
      ],
      full: future
    });
    render(<MainMenu />);

    await user.click(await screen.findByRole('button', { name: '继续槽位 1' }));

    const warning = await screen.findByText(/存档来自更新版本/);
    expect(warning.textContent).toContain('可删除后重开新局');
  });

  it('空槽写档失败只显示原因，不误报为存档损坏', async () => {
    const user = userEvent.setup();
    stubServer({ slots: emptySlots(), putStatus: 500 });
    render(<MainMenu />);

    await user.click(await screen.findByRole('button', { name: '在槽位 1 开新局' }));

    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toContain('初始存档写入失败');
    expect(warning.textContent).not.toContain('存档损坏');
    expect(useGameStore.getState().game).toBeNull();
  });
});
