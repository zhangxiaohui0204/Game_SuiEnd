// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import type { GameState } from '../../core/types';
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

/** 只保留指定势力的城池，用来构造统一/败亡局面。 */
function keepCitiesOf(state: GameState, factionId: string | null): GameState {
  const cities = Object.fromEntries(
    Object.entries(state.cities).filter(([, city]) => city.factionId === factionId)
  );
  return { ...state, cities };
}

function currentGame(): GameState {
  const game = useGameStore.getState().game;
  if (game === null) {
    throw new Error('对局未开始');
  }
  return game;
}

function enterEndgame(factionId: string | null): GameState {
  const state = keepCitiesOf(currentGame(), factionId);
  useGameStore.setState({ game: state });
  return state;
}

beforeEach(() => {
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
});

describe('P4-13 终局结算画面', () => {
  it('统一天下时展示结算画面与实况统计', () => {
    const victory = enterEndgame('tang');
    render(<GameShell />);

    expect(screen.getByRole('dialog', { name: '天下归一' })).toBeTruthy();
    expect(screen.getByText('唐已并天下，群雄尽归。')).toBeTruthy();
    expect(screen.getByText('共历')).toBeTruthy();
    expect(screen.getByText('1 月')).toBeTruthy();
    expect(screen.getByText(String(Object.keys(victory.cities).length))).toBeTruthy();
  });

  it('势力覆亡时展示败亡文案', () => {
    enterEndgame(null);
    render(<GameShell />);

    expect(screen.getByRole('dialog', { name: '势力覆亡' })).toBeTruthy();
    expect(screen.getByText('唐城池尽失，社稷不存。')).toBeTruthy();
  });

  it('终局后 dispatch 与 can 都被封盘闸门拒绝且不改状态', () => {
    const victory = enterEndgame('tang');
    const before = useGameStore.getState().game;

    const dispatched = useGameStore.getState().dispatch({ type: 'turn.end' });
    const availability = useGameStore.getState().can({ type: 'turn.end' });

    expect(dispatched.ok).toBe(false);
    expect(availability.ok).toBe(false);
    if (!dispatched.ok) {
      expect(dispatched.code).toBe('E_GAME_OVER');
      expect(dispatched.message).toBe('天下已定，无需再发号施令');
    }
    if (!availability.ok) {
      expect(availability.code).toBe('E_GAME_OVER');
    }
    expect(useGameStore.getState().game).toBe(before);
    expect(victory.cities.taiyuan.factionId).toBe('tang');
  });

  it('终局弹窗独占弹窗栈，遗留事件 offer 不再弹出', () => {
    const victory = keepCitiesOf(currentGame(), 'tang');
    useGameStore.setState({
      game: {
        ...victory,
        pendingEvents: [
          {
            id: 'pending-test-offer',
            eventId: 'event.offer',
            due: victory.date,
            payload: { eventId: 'turkic_raid' }
          }
        ]
      }
    });

    render(<GameShell />);

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: '天下归一' })).toBeTruthy();
  });

  it('返回主菜单会清空对局并回到主菜单路由', async () => {
    const user = userEvent.setup();
    enterEndgame('tang');
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '返回主菜单' }));

    expect(useGameStore.getState().game).toBeNull();
    expect(window.location.hash).toContain('#/menu');
  });
});
