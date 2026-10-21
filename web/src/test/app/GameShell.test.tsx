// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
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
});

describe('GameShell', () => {
  it('点击城池后打开详情并同步到 #/city/:id', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    expect(screen.getByText('唐 · 李渊')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /太原/ }));

    expect(window.location.hash).toBe('#/city/taiyuan');
    expect(screen.getByText('城池详情')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '太原' })).toBeTruthy();
  });

  it('直接进入 #/city/luoyang 时选中洛阳', () => {
    render(<GameShell initialCityId="luoyang" />);
    expect(screen.getByRole('heading', { name: '洛阳' })).toBeTruthy();
  });

  it('关闭详情后回到 #/game', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(window.location.hash).toBe('#/game');
  });

  it('未开局时提示返回主菜单', () => {
    useGameStore.getState().leaveGame();
    render(<GameShell />);
    expect(screen.getByText('还没有进行中的对局')).toBeTruthy();
  });
});
