// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { relationOf } from '../../core/diplomacy';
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

async function openDiplomacy(user: ReturnType<typeof userEvent.setup>) {
  render(<GameShell />);
  await user.click(screen.getByRole('button', { name: '外交' }));
  // 面板改为 React.lazy：等首个 chunk 解析完成，后续断言才是同步的。
  await screen.findByRole('region', { name: '外交面板' });
}

function factionList() {
  return screen.getByRole('list', { name: '势力列表' });
}

describe('P3-05 外交面板', () => {
  it('打开外交后显示势力列表、关系与动作，并支持关系切换', async () => {
    const user = userEvent.setup();
    await openDiplomacy(user);

    expect(screen.getByRole('region', { name: '外交面板' })).toBeTruthy();
    expect(screen.getByRole('list', { name: '势力列表' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '外交动作' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '关系矩阵' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '关系矩阵' }));
    expect(screen.getByRole('grid', { name: '关系矩阵' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '收起关系矩阵' })).toBeTruthy();
  });

  it('四次点击完成送礼，关系提升并扣金', async () => {
    const user = userEvent.setup();
    await openDiplomacy(user);

    const zheng = within(factionList()).getByRole('button', { name: /郑/ });
    await user.click(zheng);
    await user.click(screen.getByRole('button', { name: /送礼/ }));
    await user.click(screen.getByRole('button', { name: '派遣使者' }));
    const confirm = screen.getByRole('dialog', { name: '确认外交派遣' });
    await user.click(within(confirm).getByRole('button', { name: '确认派遣' }));

    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    expect(relationOf(game, 'tang', 'zheng')).toBe(8);
    expect(game.cities.taiyuan.gold).toBe(22000 - data.balance.diplomacy.giftGold);
  });

  it('关系不足时动作按钮禁用并显示原因', async () => {
    const user = userEvent.setup();
    await openDiplomacy(user);

    await user.click(within(factionList()).getByRole('button', { name: /郑/ }));
    await user.click(screen.getByRole('button', { name: /同盟/ }));

    const dispatchButton = screen.getByRole('button', { name: '派遣使者' });
    expect(dispatchButton).toHaveProperty('disabled', true);
    expect(screen.getAllByText(/关系不足/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/低|中|高/).length).toBeGreaterThan(0);
  });

  it('关系矩阵显示关系键对应的数值', async () => {
    const user = userEvent.setup();
    await openDiplomacy(user);
    await user.click(screen.getByRole('button', { name: '关系矩阵' }));

    const matrix = screen.getByRole('grid', { name: '关系矩阵' });
    expect(within(matrix).getAllByRole('gridcell').length).toBe(36);
    expect(within(matrix).getAllByText('唐').length).toBeGreaterThan(0);
  });
});
