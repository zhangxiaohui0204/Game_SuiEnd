// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MainMenu from '../../app/menu/MainMenu';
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

function stubHealth(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ app: 'sui-end', status: 'ok', version: '0.1.0' }), {
          status: 200
        })
    )
  );
}

beforeEach(() => {
  window.location.hash = '';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState()
  });
  stubHealth();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('主菜单', () => {
  it('数据就绪时显示范围统计，并可开始新游戏', async () => {
    const user = userEvent.setup();
    render(<MainMenu />);

    expect(await screen.findByText('宿主已连接')).toBeTruthy();
    expect(screen.getByText('城池')).toBeTruthy();

    const start = screen.getByRole('button', { name: '开始新游戏' });
    expect(start).toHaveProperty('disabled', false);

    await user.click(start);
    expect(useGameStore.getState().game).not.toBeNull();
    expect(window.location.hash).toBe('#/game');
  });

  it('数据加载中时禁用开始按钮，并给出原因', () => {
    useGameStore.setState({ status: 'loading', data: null, map: null });
    render(<MainMenu />);

    const start = screen.getByRole('button', { name: '开始新游戏' });
    expect(start).toHaveProperty('disabled', true);
    expect(start.getAttribute('title')).toBe('数据尚未加载完成');
  });

  it('加载失败时展示错误与重试入口', () => {
    useGameStore.setState({
      status: 'error',
      error: '数据文件 cities.json 加载失败：HTTP 500',
      data: null,
      map: null
    });
    render(<MainMenu />);

    expect(screen.getByText(/HTTP 500/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试加载' })).toBeTruthy();
  });
});
