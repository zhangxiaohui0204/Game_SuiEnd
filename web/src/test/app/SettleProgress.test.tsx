// @vitest-environment jsdom
/**
 * P5-03/F1 结算进度：确认后先上遮罩并禁用 HUD，放行后一次结算。
 * 让帧函数被替换为手动放行，避免依赖真实定时器时序。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { execute } from '../../core/commands';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import mapJson from '../../../public/data/map.json';

const settleMock = vi.hoisted(() => {
  const resolvers: Array<() => void> = [];
  return {
    resolvers,
    yieldToPaint: (): Promise<void> =>
      new Promise<void>((resolve) => {
        resolvers.push(resolve);
      })
  };
});

vi.mock('../../app/game/settleYield', () => ({ yieldToPaint: settleMock.yieldToPaint }));

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const map = validateMapData(mapJson, data.cities);

beforeEach(() => {
  window.location.hash = '#/game';
  settleMock.resolvers.length = 0;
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
  vi.unstubAllGlobals();
});

function releaseSettle(): Promise<void> {
  return act(async () => {
    settleMock.resolvers.splice(0).forEach((resolve) => resolve());
    await Promise.resolve();
  });
}

describe('P5-03/F1 结算进度', () => {
  it('确认后出现结算遮罩并禁用 HUD，完成后日期 +1 月且与直接结算逐字段一致', async () => {
    const user = userEvent.setup();
    const before = useGameStore.getState().game;
    if (before === null) {
      throw new Error('开局失败');
    }
    // 旧实现路径：同一状态下直接走命令层，作为逐字段比对的期望值。
    const expected = execute(
      before,
      { type: 'turn.end' },
      { actorFactionId: before.playerFactionId, balance: data.balance }
    );
    if (!expected.ok) {
      throw new Error(expected.message);
    }

    render(<GameShell />);
    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.click(screen.getByRole('button', { name: '确认结束' }));

    expect(screen.getByText('正在结算本月…')).toBeTruthy();
    expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 1 });

    for (const name of ['结束回合', '保存', '批量', '返回主菜单']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveProperty('disabled', true);
      expect(button.getAttribute('title')).toContain('结算');
    }

    await releaseSettle();

    await waitFor(() =>
      expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 2 })
    );
    expect(screen.queryByText('正在结算本月…')).toBeNull();
    // 结算后可能自动弹出事件弹窗（Radix 会给背景加 aria-hidden），这里按 hidden 查询。
    expect(screen.getByRole('button', { name: '结束回合', hidden: true })).toHaveProperty(
      'disabled',
      false
    );
    expect(useGameStore.getState().game).toEqual(expected.state);
    expect(screen.getAllByText(/617年2月结算完成/).length).toBeGreaterThan(0);
  });

  it('结算中重复点击结束回合不会连续结算两个月', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.click(screen.getByRole('button', { name: '确认结束' }));

    const endTurn = screen.getByRole('button', { name: '结束回合' });
    expect(endTurn).toHaveProperty('disabled', true);
    await user.click(endTurn);
    expect(settleMock.resolvers).toHaveLength(1);

    await releaseSettle();
    await waitFor(() =>
      expect(useGameStore.getState().game?.date).toEqual({ year: 617, month: 2 })
    );
  });
});
