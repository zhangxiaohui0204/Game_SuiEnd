// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MainMenu from '../../app/menu/MainMenu';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { buildSaveMeta, serializeSave } from '../../core/save';
import { initGame } from '../../core/state';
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
      return new Response(null, { status: 204 });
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
});
