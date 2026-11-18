// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import IntelPanel from '../../app/city/IntelPanel';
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

describe('城池情报页', () => {
  it('接壤敌城按默认 1 级情报只给倍数，不给精确兵力', () => {
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }

    render(<IntelPanel city={game.cities.taiyuan} />);

    expect(screen.getByText(/周边接壤敌城/)).toBeTruthy();
    expect(screen.getByText('洺州')).toBeTruthy();
    expect(screen.getAllByText(/约 .* 倍/).length).toBeGreaterThan(0);
  });

  it('情报等级 0 时只说「情报不足」，不泄露兵力倍数', () => {
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    useGameStore.setState({
      game: {
        ...game,
        flags: { ...game.flags, 'intel.tang|zheng': 0, 'intel.tang|xia': 0 }
      }
    });

    render(<IntelPanel city={game.cities.taiyuan} />);

    expect(screen.getAllByText('情报不足').length).toBeGreaterThan(1);
    expect(screen.queryByText(/约 .* 倍/)).toBeNull();
  });

  it('派斥候成功后该势力情报升到 2 级，列表改为精确兵力', async () => {
    const user = userEvent.setup();
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }

    render(<IntelPanel city={game.cities.taiyuan} />);
    expect(screen.getAllByText(/约 .* 倍/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /侦察/ }));

    const after = useGameStore.getState().game;
    expect(after?.flags['intel.tang|xia']).toBe(2);
    expect(screen.queryByText(/约 .* 倍/)).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('升至 2 级');
    // 已到 2 级后重复侦察只白扣金，按钮应禁用并说明原因。
    expect(screen.getByRole('button', { name: /侦察/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/侦察不可用：夏 已是详细情报/)).toBeTruthy();
  });
});
