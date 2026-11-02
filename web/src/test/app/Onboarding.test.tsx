// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { ONBOARDING_STORAGE_KEY } from '../../app/onboarding/useOnboarding';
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
  window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  window.location.hash = '#/game';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState(),
    activeSlot: null
  });
  useGameStore.getState().startNewGame({ seed: 42 });
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
});

describe('P4-11 首月引导', () => {
  it('首次进入显示第一步，纯鼠标可推进到第四步', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    expect(screen.getByText(/第 1 \/ 4 步 · 选一座城/)).toBeTruthy();
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(
      true
    );

    await user.click(screen.getByRole('button', { name: '下一步' }));
    expect(screen.getByText(/第 2 \/ 4 步 · 做一件内政/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '下一步' }));
    await user.click(screen.getByRole('button', { name: '下一步' }));

    expect(screen.getByText(/第 4 \/ 4 步 · 存档自动完成/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '开始游戏' })).toBeTruthy();
  });

  it('走完后写入标记并隐藏引导条', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '跳过' }));

    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBe('1');
    expect(screen.queryByRole('status', { name: '首月引导' })).toBeNull();
  });

  it('已看过引导时不再显示', () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    render(<GameShell />);

    expect(screen.queryByRole('status', { name: '首月引导' })).toBeNull();
  });
});

describe('P4-11 图鉴帮助面板', () => {
  it('图鉴入口可用，三页签可切换且含关键规则', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    const nav = screen.getByRole('button', { name: '图鉴' }) as HTMLButtonElement;
    expect(nav.disabled).toBe(false);

    await user.click(nav);
    expect(await screen.findByRole('region', { name: '帮助面板' })).toBeTruthy();
    expect(screen.getByText(/点击地图上的任意己方城池/)).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: '规则速查' }));
    expect(screen.getByText(/每城每月只能执行 1 条/)).toBeTruthy();
    expect(screen.getByText(/3 个槽位、14 项政策/)).toBeTruthy();
    // P5-03/F4：明确回合制，并说明访贤与内政共用行动位。
    expect(screen.getByText(/只有点「结束回合」才推进一月/)).toBeTruthy();
    expect(screen.getByText(/与「访贤纳士」共用/)).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: '历史惯性' }));
    expect(screen.getByText(/史实只作限时、带条件的目标权重/)).toBeTruthy();
  });

  it('可从帮助面板重看首月引导', async () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '图鉴' }));
    await user.click(await screen.findByRole('button', { name: '重看首月引导' }));

    expect(screen.getByText(/第 1 \/ 4 步 · 选一座城/)).toBeTruthy();
    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();
  });
});
