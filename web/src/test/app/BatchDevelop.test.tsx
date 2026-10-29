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
  window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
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

  // 拉满本势力金/粮，确保批量开垦有足够目标（否则确认按钮会禁用）
  const game = useGameStore.getState().game;
  if (game !== null) {
    const cities = Object.fromEntries(
      Object.entries(game.cities).map(([id, city]) =>
        city.factionId === 'tang' ? [id, { ...city, gold: 99999, food: 99999 }] : [id, city]
      )
    );
    useGameStore.setState({ game: { ...game, cities } });
  }
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
});

describe('P4-12 批量内政', () => {
  it('HUD 批量入口 → 选择指令 → 一次确认完成全部可执行城池', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '批量' }));
    expect(await screen.findByRole('dialog', { name: '批量内政' })).toBeTruthy();

    const confirm = await screen.findByRole('button', { name: /确认执行/ });
    expect(confirm.textContent).toMatch(/\d+ 城/);
    await user.click(confirm);

    // toast 与日志条都会显示汇总，所以用 findAll
    expect((await screen.findAllByText(/批量开垦：\d+ 城完成/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog', { name: '批量内政' })).toBeNull();
  });

  it('全部城池本月已执行时，确认按钮禁用并给出原因', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '批量' }));
    const first = await screen.findByRole('button', { name: /确认执行/ });
    await user.click(first);
    expect((await screen.findAllByText(/批量开垦：\d+ 城完成/)).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '批量' }));
    const again = await screen.findByRole('button', { name: /确认执行|没有可执行/ });
    expect((again as HTMLButtonElement).disabled).toBe(true);
    expect(again.getAttribute('title') ?? '').not.toBe('');
  });
});
