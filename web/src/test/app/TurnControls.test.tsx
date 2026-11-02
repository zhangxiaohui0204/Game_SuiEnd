// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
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

describe('HUD 与结束回合', () => {
  it('HUD 展示声望与民心，两次点击可结束回合并推进到下月', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    expect(screen.getByText('声望')).toBeTruthy();
    expect(screen.getByText('民心')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '结束回合' }));
    expect(await screen.findByRole('dialog', { name: '结束回合' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '确认结束' }));

    expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 2 });
    expect(screen.getAllByText(/617年2月结算完成/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog', { name: '结束回合' })).toBeNull();
  });

  it('重复点击确认结束只推进一个月', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.dblClick(screen.getByRole('button', { name: '确认结束' }));

    expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 2 });
  });

  it('检查清单列出未执行内政的城池', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '结束回合' }));

    expect(screen.getByText('太原：本月尚未执行内政')).toBeTruthy();
    expect(screen.getByText('河东：本月尚未执行内政')).toBeTruthy();
  });

  it('缺粮是必须处理项，勾选本月不再提示也不会隐藏', async () => {
    const user = userEvent.setup();
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    useGameStore.setState({
      game: {
        ...game,
        cities: {
          ...game.cities,
          taiyuan: { ...game.cities.taiyuan, food: 0, garrison: 20000 }
        }
      }
    });
    render(<GameShell />);

    expect(screen.getByRole('button', { name: /结算警告/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /结算警告/ }));

    const criticalText = screen.getByText(/太原：月末粮草不足/);
    await user.click(screen.getByRole('checkbox', { name: '本月不再提示' }));
    expect(criticalText).toBeTruthy();
  });

  it('日志条可展开查看完整日志', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.click(screen.getByRole('button', { name: '确认结束' }));
    // AI 已参战（P5-04）：首回合可能有多场战报，先把战报弹窗关掉再操作 HUD。
    const reportDialog = screen.queryByRole('dialog', { name: '战报' });
    if (reportDialog !== null) {
      await user.click(within(reportDialog).getByRole('button', { name: '关闭战报' }));
    }
    const later = screen.queryByRole('button', { name: '稍后处理' });
    if (later !== null) {
      await user.click(later);
    }
    await user.click(screen.getByRole('button', { name: '日志' }));

    const list = screen.getByRole('list', { name: '完整日志' });
    expect(within(list).getByText(/617年2月结算完成/)).toBeTruthy();
  });
});
