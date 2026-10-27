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

describe('P3-09 纯鼠标走查', () => {
  it('内政导航可打开君主城并完成一次开垦，再切换五套面板', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '内政' }));
    expect(await screen.findByRole('dialog', { name: /太原/ })).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: '内政' }));
    await user.click(screen.getByRole('button', { name: '开垦' }));
    await user.click(screen.getByRole('button', { name: '执行指令' }));
    await user.click(screen.getByRole('button', { name: '确认执行' }));

    const agriculture = useGameStore.getState().game?.cities.taiyuan.agriculture ?? 0;
    expect(agriculture).toBeGreaterThan(55);

    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    // 以下面板改为 React.lazy：等各自 chunk 解析完成再断言。
    await user.click(screen.getByRole('button', { name: '人事' }));
    expect(await screen.findByRole('region', { name: '人事面板' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '军务' }));
    expect(await screen.findByRole('region', { name: '军务面板' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '外交' }));
    expect(await screen.findByRole('region', { name: '外交面板' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '朝政' }));
    expect(await screen.findByRole('region', { name: '政策面板' })).toBeTruthy();
  });
});
