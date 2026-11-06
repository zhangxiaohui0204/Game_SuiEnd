// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { HISTORY_INERTIA_FLAG } from '../../core/commands';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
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

beforeEach(() => {
  window.location.hash = '#/game';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState()
  });
  useGameStore.getState().startNewGame({ seed: 42 });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubSaveFetch() {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      return new Response(null, { status: 204 });
    }
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('GameShell', () => {
  it('点击城池后打开详情并同步到 #/city/:id', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    expect(screen.getByText('唐 · 李渊')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /太原/ }));

    expect(window.location.hash).toBe('#/city/taiyuan');
    // 城池抽屉改为 React.lazy：等首个 chunk 解析完成再断言。
    expect(await screen.findByText('城池详情')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '太原' })).toBeTruthy();
  });

  it('直接进入 #/city/luoyang 时选中洛阳', async () => {
    render(<GameShell initialCityId="luoyang" />);
    expect(await screen.findByRole('heading', { name: '洛阳' })).toBeTruthy();
  });

  it('关闭详情后回到 #/game', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('button', { name: '关闭详情' }));
    expect(window.location.hash).toBe('#/game');
  });

  it('选定夏开局后 HUD 显示「夏 · 窦建德」与 4 城', () => {
    useGameStore.getState().startNewGame({ seed: 42, playerFactionId: 'xia' });
    render(<GameShell />);

    expect(screen.getByText('夏 · 窦建德')).toBeTruthy();
    expect(useGameStore.getState().game?.playerFactionId).toBe('xia');
    expect(
      Object.values(useGameStore.getState().game?.cities ?? {}).filter(
        (city) => city.factionId === 'xia'
      )
    ).toHaveLength(4);
  });

  it('未开局时提示返回主菜单', () => {
    useGameStore.getState().leaveGame();
    render(<GameShell />);
    expect(screen.getByText('还没有进行中的对局')).toBeTruthy();
  });
});

describe('存档与历史惯性', () => {
  it('结束回合成功后自动写入活跃槽', async () => {
    const user = userEvent.setup();
    const fetchMock = stubSaveFetch();
    useGameStore.setState({ activeSlot: 'slot2' });
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.click(screen.getByRole('button', { name: '确认结束' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/saves/slot2');
    expect(init.method).toBe('PUT');
    const body = JSON.parse(String(init.body)) as {
      state: { date: { year: number; month: number } };
      meta: { turnCount: number };
    };
    expect(body.state.date).toEqual({ year: 617, month: 2 });
    expect(body.meta.turnCount).toBe(2);
  });

  it('手动保存写入活跃槽并提示槽位', async () => {
    const user = userEvent.setup();
    const fetchMock = stubSaveFetch();
    useGameStore.setState({ activeSlot: 'slot1' });
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(screen.getByText('已保存到 槽位 1')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('未选槽位时保存按钮禁用', () => {
    render(<GameShell />);
    expect(screen.getByRole('button', { name: '保存' })).toHaveProperty('disabled', true);
  });

  it('历史惯性默认“中”，点击“强”写入 flags', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    expect(screen.getByRole('button', { name: '中' }).getAttribute('aria-pressed')).toBe('true');
    expect(useGameStore.getState().game?.flags[HISTORY_INERTIA_FLAG]).toBe(2);

    await user.click(screen.getByRole('button', { name: '强' }));

    expect(useGameStore.getState().game?.flags[HISTORY_INERTIA_FLAG]).toBe(3);
    expect(screen.getByRole('button', { name: '强' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('每 60 秒自动存档一次未落盘改动', async () => {
    const fetchMock = stubSaveFetch();
    useGameStore.setState({ activeSlot: 'slot1' });
    const intervalSpy = vi.spyOn(window, 'setInterval');
    render(<GameShell />);

    act(() => {
      useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    });
    expect(useGameStore.getState().dirty).toBe(true);

    const auto = intervalSpy.mock.calls.find((call) => call[1] === 60_000);
    expect(auto).toBeTruthy();
    if (auto === undefined) {
      return;
    }
    const run = auto[0] as () => void;
    await act(async () => {
      run();
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(useGameStore.getState().dirty).toBe(false);
  });

  it('有未保存进度时返回主菜单弹出确认，取消后留在对局', async () => {
    useGameStore.setState({ activeSlot: 'slot1' });
    stubSaveFetch();
    const user = userEvent.setup();
    render(<GameShell />);

    act(() => {
      useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    });
    await user.click(screen.getByRole('button', { name: '返回主菜单' }));

    const dialog = await screen.findByRole('dialog', { name: '有未保存的进度' });
    expect(within(dialog).getByText(/自动存档每 60 秒检查一次/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: '取消' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '有未保存的进度' })).toBeNull()
    );
    expect(window.location.hash).toBe('#/game');
    expect(useGameStore.getState().game).not.toBeNull();
  });

  it('返回主菜单时选择保存并返回会写入活跃槽并离开', async () => {
    const fetchMock = stubSaveFetch();
    useGameStore.setState({ activeSlot: 'slot1' });
    const user = userEvent.setup();
    render(<GameShell />);

    act(() => {
      useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    });
    await user.click(screen.getByRole('button', { name: '返回主菜单' }));
    const dialog = await screen.findByRole('dialog', { name: '有未保存的进度' });
    await user.click(within(dialog).getByRole('button', { name: '保存并返回' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.location.hash).toBe('#/menu'));
    expect(useGameStore.getState().game).toBeNull();
  });

  it('没有未保存改动时返回主菜单不弹确认', async () => {
    useGameStore.setState({ activeSlot: 'slot1' });
    stubSaveFetch();
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '返回主菜单' }));

    expect(screen.queryByRole('dialog', { name: '有未保存的进度' })).toBeNull();
    expect(window.location.hash).toBe('#/menu');
  });

  it('返回主菜单时选择直接返回会放弃未保存进度', async () => {
    const fetchMock = stubSaveFetch();
    useGameStore.setState({ activeSlot: 'slot1' });
    const user = userEvent.setup();
    render(<GameShell />);

    act(() => {
      useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    });
    await user.click(screen.getByRole('button', { name: '返回主菜单' }));
    const dialog = await screen.findByRole('dialog', { name: '有未保存的进度' });
    await user.click(within(dialog).getByRole('button', { name: '直接返回' }));

    await waitFor(() => expect(window.location.hash).toBe('#/menu'));
    expect(useGameStore.getState().game).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('有未保存进度时关闭页面触发原生提示', () => {
    useGameStore.setState({ activeSlot: 'slot1' });
    render(<GameShell />);
    act(() => {
      useGameStore.getState().dispatch({ type: 'settings.historyInertia', level: 'strong' });
    });

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });
});

describe('空缺提示', () => {
  it('P5-04 导航「人事」显示可任命空缺徽标与说明', async () => {
    render(<GameShell />);

    const nav = await screen.findByRole('navigation', { name: '主导航' });
    const navButton = within(nav).getByRole('button', { name: /人事/ });
    const badge = navButton.querySelector('.nav-badge');

    expect(badge).not.toBeNull();
    expect(Number(badge?.textContent)).toBeGreaterThan(0);
    // 徽标只有数字，悬停标题里必须能读到含义
    expect(navButton.getAttribute('title')).toMatch(/个可任命空缺/);
  });
});
