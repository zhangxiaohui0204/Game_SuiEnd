// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import type { PendingEvent } from '../../core/types';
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

function offer(eventId: string): PendingEvent {
  return {
    id: `event-offer-${eventId}`,
    eventId: 'event.offer',
    due: { year: 617, month: 1 },
    payload: { eventId }
  };
}

function withOffers(eventIds: string[]): void {
  const game = useGameStore.getState().game;
  if (game === null) {
    return;
  }
  useGameStore.setState({
    game: {
      ...game,
      pendingEvents: [...game.pendingEvents, ...eventIds.map((id) => offer(id))]
    }
  });
}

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

describe('P3-07 事件弹窗', () => {
  it('单击选项只高亮，确认后才执行，并展示后果预览', async () => {
    withOffers(['jinyang_banner']);
    const user = userEvent.setup();
    render(<GameShell />);

    const dialog = await screen.findByRole('dialog', { name: /晋阳誓师/ });
    expect(within(dialog).getByText('晋阳誓师')).toBeTruthy();
    expect(within(dialog).getByText(/待处理事件 1 个/)).toBeTruthy();

    const raise = within(dialog).getByRole('button', { name: /举义/ });
    await user.click(raise);

    expect(useGameStore.getState().game?.pendingEvents).toHaveLength(1);
    expect(within(dialog).getByText(/后果预览/)).toBeTruthy();
    expect(within(dialog).getAllByText(/金 -500/).length).toBeGreaterThan(0);

    await user.click(within(dialog).getByRole('button', { name: '确认选择' }));
    const after = useGameStore.getState().game;
    expect(after?.pendingEvents.filter((event) => event.eventId === 'event.offer')).toHaveLength(0);
    expect(after?.flags['event.choice.jinyang_banner']).toBe(0);
    expect(after?.cities.taiyuan.gold).toBe(22000 - 500);
  });

  it('可稍后处理并从 HUD 重新打开事件', async () => {
    withOffers(['jinyang_banner']);
    const user = userEvent.setup();
    render(<GameShell />);

    await screen.findByRole('dialog', { name: /晋阳誓师/ });
    await user.click(screen.getByRole('button', { name: '稍后处理' }));
    expect(screen.queryByRole('dialog', { name: /晋阳誓师/ })).toBeNull();
    expect(useGameStore.getState().game?.pendingEvents).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '事件 1' }));
    expect(await screen.findByRole('dialog', { name: /晋阳誓师/ })).toBeTruthy();
  });

  it('多个 offer 按队列逐个处理', async () => {
    withOffers(['jinyang_banner', 'harvest_festival']);
    const user = userEvent.setup();
    render(<GameShell />);

    const first = await screen.findByRole('dialog', { name: /晋阳誓师/ });
    await user.click(within(first).getByRole('button', { name: /缓图/ }));
    await user.click(within(first).getByRole('button', { name: '确认选择' }));

    const second = await screen.findByRole('dialog', { name: /秋收/ });
    expect(within(second).getByText('秋收')).toBeTruthy();
    expect(within(second).getByText(/待处理事件 1 个/)).toBeTruthy();
    expect(within(second).getAllByRole('button').length).toBeGreaterThanOrEqual(3);
  });
});
