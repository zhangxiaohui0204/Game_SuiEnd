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

function disabledButtons(): HTMLButtonElement[] {
  return screen
    .getAllByRole('button')
    .filter((button): button is HTMLButtonElement => button instanceof HTMLButtonElement)
    .filter((button) => button.disabled);
}

describe('P3-08 鼠标审计', () => {
  it('初始 HUD 与人事面板的禁用按钮都有原因', async () => {
    const user = userEvent.setup();
    render(<GameShell />);

    for (const button of disabledButtons()) {
      expect(button.getAttribute('title') ?? button.getAttribute('aria-label')).toBeTruthy();
    }

    await user.click(screen.getByRole('button', { name: '人事' }));
    // 人事面板改为 React.lazy：等首个 chunk 解析完成再点页签。
    await user.click(await screen.findByRole('tab', { name: /俘虏/ }));

    const emptyCaptive = screen.getByRole('button', { name: '处理俘虏' });
    expect(emptyCaptive).toHaveProperty('disabled', true);
    expect(emptyCaptive.getAttribute('title')).toBe('当前没有俘虏');
  });
});
