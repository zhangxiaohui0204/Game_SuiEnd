// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import BattleReportDialog from '../../app/military/BattleReportDialog';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { takeCaptive } from '../../core/personnelCommands';
import type { BattleReport } from '../../core/types';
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

function createArmy(): void {
  const result = useGameStore.getState().dispatch({
    type: 'army.create',
    cityId: 'taiyuan',
    leaderId: 'li_shimin',
    deputyIds: [],
    troops: { infantry: 2000, cavalry: 500, archer: 500, navy: 0 },
    food: 1000
  });
  expect(result.ok).toBe(true);
}

function addCaptive(): void {
  const game = useGameStore.getState().game;
  if (game === null) {
    return;
  }
  const next = takeCaptive(game, 'duan_da', 'tang', 'taiyuan', 'zheng');
  useGameStore.setState({ game: next });
}

function sampleReport(): BattleReport {
  return {
    id: 'battle-1',
    date: { year: 617, month: 2 },
    cityId: 'mingzhou',
    cityName: '洺州',
    attackerFactionId: 'tang',
    attackerFactionName: '唐',
    defenderFactionId: 'xia',
    defenderFactionName: '夏',
    attackerLeaderId: 'li_shimin',
    attackerLeaderName: '李世民',
    defenderLeaderId: 'liu_heita',
    defenderLeaderName: '刘黑闼',
    attackerTroops: 3000,
    defenderTroops: 500,
    attackerPower: 9000,
    defenderPower: 2000,
    attackerLosses: 100,
    defenderLosses: 300,
    attackerSurvivors: 2900,
    defenderSurvivors: 200,
    randomRoll: 0.5,
    winner: 'attacker',
    cityCaptured: true,
    formation: 'fish_scale',
    tactics: ['charge'],
    duel: { winner: 'attacker', attackerScore: 80, defenderScore: 70 },
    attackerMorale: 100,
    defenderMorale: 60,
    capturedOfficerIds: ['duan_da'],
    siegeLevel: 0,
    lines: ['唐军破城', '守军溃退']
  };
}

describe('P3-04 战前/战报/俘虏', () => {
  it('军务卡片可打开战前军令并写回阵型/战法', async () => {
    createArmy();
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '军务' }));
    // 军务面板改为 React.lazy：等首个 chunk 解析完成再点卡片动作。
    await user.click(await screen.findByRole('button', { name: '战前军令' }));

    const dialog = await screen.findByRole('dialog', { name: '战前军令' });
    await user.click(within(dialog).getByRole('button', { name: /方圆/ }));
    const charge = within(dialog).queryByRole('button', { name: /突击/ });
    if (charge !== null) {
      await user.click(charge);
    }
    await user.click(within(dialog).getByRole('button', { name: '确认军令' }));

    const army = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(army?.formation).toBe('square');
    expect(army?.tactics).toContain('charge');
  });

  it('战报展示阵法、战法、单挑、俘获与处理战俘入口', () => {
    const onOpenCaptives = vi.fn();
    render(
      <BattleReportDialog
        reports={[sampleReport()]}
        onClose={() => undefined}
        onOpenCaptives={onOpenCaptives}
      />
    );

    const dialog = screen.getByRole('dialog', { name: '战报' });
    expect(within(dialog).getByText(/阵法 鱼鳞/)).toBeTruthy();
    expect(within(dialog).getByText(/战法 突击/)).toBeTruthy();
    expect(within(dialog).getByText(/单挑 攻方胜/)).toBeTruthy();
    expect(within(dialog).getByText(/段达/)).toBeTruthy();
    const captureButton = within(dialog).getByRole('button', { name: '处理战俘' });
    captureButton.click();
    expect(onOpenCaptives).toHaveBeenCalledTimes(1);
  });

  it('我方战报直接展开，他国战事默认折叠在「天下战事」里', async () => {
    const user = userEvent.setup();
    const own = sampleReport();
    const foreign: BattleReport = {
      ...sampleReport(),
      id: 'battle-2',
      cityId: 'liyang',
      cityName: '黎阳',
      attackerFactionId: 'wei',
      attackerFactionName: '魏',
      attackerLeaderId: 'li_mi',
      attackerLeaderName: '李密',
      defenderFactionId: 'xia',
      defenderFactionName: '夏',
      capturedOfficerIds: [],
      lines: ['魏军攻黎阳']
    };

    render(<BattleReportDialog reports={[own, foreign]} onClose={() => undefined} />);

    const dialog = screen.getByRole('dialog', { name: '战报' });
    expect(within(dialog).getByText(/我方 1 场/)).toBeTruthy();
    expect(within(dialog).getByText(/李世民/)).toBeTruthy();

    const toggle = within(dialog).getByRole('button', { name: /天下战事 · 1 场/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(dialog).queryByText(/李密/)).toBeNull();

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(dialog).getByText(/李密/)).toBeTruthy();
  });

  it('我方守城的战报同样直接展开，且不出现天下战事入口', () => {
    const defending: BattleReport = {
      ...sampleReport(),
      id: 'battle-4',
      cityId: 'taiyuan',
      cityName: '太原',
      attackerFactionId: 'xia',
      attackerFactionName: '夏',
      attackerLeaderId: 'liu_heita',
      attackerLeaderName: '刘黑闼',
      defenderFactionId: 'tang',
      defenderFactionName: '唐',
      winner: 'defender',
      cityCaptured: false,
      capturedOfficerIds: []
    };

    render(<BattleReportDialog reports={[defending]} onClose={() => undefined} />);

    const dialog = screen.getByRole('dialog', { name: '战报' });
    expect(within(dialog).getByText(/我方 1 场/)).toBeTruthy();
    expect(within(dialog).getByText(/刘黑闼/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /天下战事/ })).toBeNull();
  });

  it('只有他国战事时提示本月无己方战事', () => {
    const foreign: BattleReport = {
      ...sampleReport(),
      id: 'battle-3',
      attackerFactionId: 'wei',
      attackerFactionName: '魏',
      attackerLeaderId: 'li_mi',
      attackerLeaderName: '李密',
      defenderFactionId: 'xia',
      defenderFactionName: '夏',
      capturedOfficerIds: []
    };

    render(<BattleReportDialog reports={[foreign]} onClose={() => undefined} />);

    const dialog = screen.getByRole('dialog', { name: '战报' });
    expect(within(dialog).getByText('本月没有己方参战的战斗。')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /天下战事 · 1 场/ })).toBeTruthy();
  });

  it('俘虏弹窗提供招降/收押/释放/处决，释放需确认', async () => {
    addCaptive();
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '军务' }));
    await user.click(screen.getByRole('button', { name: '俘虏 1' }));
    const dialog = await screen.findByRole('dialog', { name: '俘虏' });

    for (const label of ['招降', '收押', '释放', '处决']) {
      expect(within(dialog).getByRole('button', { name: label })).toBeTruthy();
    }

    await user.click(within(dialog).getByRole('button', { name: '释放' }));
    expect(screen.getByRole('alertdialog', { name: '确认俘虏操作' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '确认' }));

    expect(useGameStore.getState().game?.personnel.captives).toHaveLength(0);
    expect(within(dialog).getByText(/段达已释放/)).toBeTruthy();
  });

  it('处决使用红色二次确认', async () => {
    addCaptive();
    const user = userEvent.setup();
    render(<GameShell />);

    await user.click(screen.getByRole('button', { name: '军务' }));
    await user.click(screen.getByRole('button', { name: '俘虏 1' }));
    const dialog = await screen.findByRole('dialog', { name: '俘虏' });

    await user.click(within(dialog).getByRole('button', { name: '处决' }));
    const confirm = screen.getByRole('alertdialog', { name: '确认俘虏操作' });
    expect(confirm.className).toContain('danger');
    await user.click(within(confirm).getByRole('button', { name: '确认' }));

    expect(useGameStore.getState().game?.personnel.captives).toHaveLength(0);
    expect(useGameStore.getState().game?.officers.duan_da.alive).toBe(false);
  });
});
