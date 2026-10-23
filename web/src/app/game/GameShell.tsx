/**
 * 游戏外壳（P1）：HUD、左侧导航、SVG 主地图、城池抽屉与结束回合流程。
 * P1-07 补齐：资源栏（含声望/民心）、结算警告、检查清单、toast 与可展开日志条。
 */
import { useEffect, useMemo, useState } from 'react';
import { HISTORY_INERTIA_ORDER, historyInertiaOf } from '../../core/commands';
import { seasonOfMonth, type Season } from '../../core/economy';
import { turnIndex } from '../../core/log';
import { advanceDate } from '../../core/turn';
import { buildTurnChecklist } from '../../core/turnChecklist';
import type { BattleReport, GameState, HistoryInertiaLevel } from '../../core/types';
import { formatNumber, formatWan } from '../format';
import GameMap from '../map/GameMap';
import CityDrawer from '../city/CityDrawer';
import BattleReportDialog from '../military/BattleReportDialog';
import MilitaryOverview from '../military/MilitaryOverview';
import PolicyPanel from '../policy/PolicyPanel';
import { navigate } from '../router';
import { useGameStore } from '../store/gameStore';
import TurnChecklistDialog from './TurnChecklistDialog';

const NAV_ITEMS = ['地图', '内政', '人事', '军务', '外交', '朝政', '图鉴'] as const;

const INERTIA_LABELS: Record<HistoryInertiaLevel, string> = {
  off: '关闭',
  weak: '弱',
  medium: '中',
  strong: '强'
};

const INERTIA_HINTS: Record<HistoryInertiaLevel, string> = {
  off: 'AI 不偏好史实目标',
  weak: '史实目标权重较低',
  medium: '史实目标权重适中（默认）',
  strong: '史实目标权重较高'
};

const SLOT_LABELS: Record<string, string> = {
  slot1: '槽位 1',
  slot2: '槽位 2',
  slot3: '槽位 3'
};

const SEASON_LABELS: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬'
};

interface ResourceTotals {
  gold: number;
  food: number;
  population: number;
  garrison: number;
}

interface ToastState {
  tone: 'success' | 'error';
  text: string;
}

/** 汇总玩家势力资源；HUD 与结束回合摘要共用，避免两条口径。 */
function sumResources(state: GameState, factionId: string): ResourceTotals {
  let totals: ResourceTotals = { gold: 0, food: 0, population: 0, garrison: 0 };
  for (const city of Object.values(state.cities)) {
    if (city.factionId !== factionId) {
      continue;
    }
    totals = {
      gold: totals.gold + city.gold,
      food: totals.food + city.food,
      population: totals.population + city.population,
      garrison: totals.garrison + city.garrison
    };
  }
  return totals;
}

function signedNumber(value: number): string {
  const rounded = Math.round(value);
  return `${rounded >= 0 ? '+' : '-'}${formatNumber(Math.abs(rounded))}`;
}

interface GameShellProps {
  initialCityId?: string;
}

export default function GameShell({ initialCityId }: GameShellProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const map = useGameStore((state) => state.map);
  const ui = useGameStore((state) => state.ui);
  const dispatch = useGameStore((state) => state.dispatch);
  const selectCity = useGameStore((state) => state.selectCity);
  const closeCityPanel = useGameStore((state) => state.closeCityPanel);
  const leaveGame = useGameStore((state) => state.leaveGame);
  const activeSlot = useGameStore((state) => state.activeSlot);
  const saveActiveSlot = useGameStore((state) => state.saveActiveSlot);

  const [checklistOpen, setChecklistOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [battleReports, setBattleReports] = useState<BattleReport[]>([]);
  const [saving, setSaving] = useState(false);
  const [activeView, setActiveView] = useState<'map' | 'policy' | 'military'>('map');

  const checklist = useMemo(
    () => (game && data ? buildTurnChecklist(game, data.balance) : null),
    [game, data]
  );

  // 路由是选中态的深链入口：进入 #/city/:id 打开详情，回到 #/game 关闭详情。
  useEffect(() => {
    if (initialCityId) {
      setActiveView('map');
      selectCity(initialCityId);
      return;
    }
    if (useGameStore.getState().ui.selectedCityId !== null) {
      closeCityPanel();
    }
  }, [initialCityId, selectCity, closeCityPanel]);

  // toast 只是瞬时反馈，不写 GameState；6 秒后自动消失，回合摘要足够读完。
  useEffect(() => {
    if (toast === null) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!game || !data) {
    return (
      <section className="panel">
        <p className="panel-label">尚未开始</p>
        <h2>还没有进行中的对局</h2>
        <p className="muted">请先回到主菜单，选择一个存档槽位开始新局或继续已有存档。</p>
        <button type="button" className="primary" onClick={() => navigate({ name: 'menu' })}>
          返回主菜单
        </button>
      </section>
    );
  }

  const faction = game.factions[game.playerFactionId];
  const ruler = faction ? game.officers[faction.rulerId] : undefined;
  const ownedCities = Object.values(game.cities).filter(
    (city) => city.factionId === game.playerFactionId
  );
  const totals = sumResources(game, game.playerFactionId);
  const morale =
    totals.population > 0
      ? Math.round(
          ownedCities.reduce((sum, city) => sum + city.morale * city.population, 0) /
            totals.population
        )
      : 0;

  const critical = checklist?.critical ?? [];
  const foodWarnings = critical.filter((item) => item.kind === 'foodShortage').length;
  const arrearWarnings = critical.filter((item) => item.kind === 'arrears').length;
  const warningParts: string[] = [];
  if (foodWarnings > 0) {
    warningParts.push(`缺粮 ${foodWarnings}`);
  }
  if (arrearWarnings > 0) {
    warningParts.push(`欠饷 ${arrearWarnings}`);
  }
  const warningLabel = warningParts.join(' · ');

  const lastLog = game.log.length > 0 ? game.log[game.log.length - 1] : undefined;
  const nextDate = advanceDate(game.date.year, game.date.month);
  const historyInertia = historyInertiaOf(game);

  const handleSave = async (): Promise<void> => {
    setSaving(true);
    const result = await saveActiveSlot();
    setSaving(false);
    setToast(
      result.ok
        ? { tone: 'success', text: `已保存到 ${activeSlot ? SLOT_LABELS[activeSlot] : '活跃槽位'}` }
        : { tone: 'error', text: `保存失败：${result.message}` }
    );
  };

  const handleInertia = (level: HistoryInertiaLevel): void => {
    const result = dispatch({ type: 'settings.historyInertia', level });
    if (!result.ok) {
      setToast({ tone: 'error', text: `${result.code} · ${result.message}` });
    }
  };

  const handleLeave = (): void => {
    leaveGame();
    navigate({ name: 'menu' });
  };

  const handleSelectCity = (cityId: string): void => {
    setActiveView('map');
    selectCity(cityId);
    navigate({ name: 'city', cityId });
  };

  const handleCloseCity = (): void => {
    closeCityPanel();
    navigate({ name: 'game' });
  };

  const handleNav = (index: number): void => {
    if (index === 0) {
      setActiveView('map');
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      return;
    }
    if (index === 3) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('military');
    }
    if (index === 5) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('policy');
    }
  };

  const handleEndTurn = (): void => {
    const before = sumResources(game, game.playerFactionId);
    const result = dispatch({ type: 'turn.end' });
    if (!result.ok) {
      setToast({ tone: 'error', text: `${result.code} · ${result.message}` });
      return;
    }
    const reports = result.events.flatMap((event) =>
      event.type === 'battle.finished' ? [event.report] : []
    );
    setBattleReports(reports);

    const after = sumResources(result.state, result.state.playerFactionId);
    const reportSuffix = reports.length > 0 ? ` · 战报 ${reports.length} 场` : '';
    setToast({
      tone: 'success',
      text:
        `${result.state.date.year}年${result.state.date.month}月结算完成 · ` +
        `金 ${signedNumber(after.gold - before.gold)} · 粮 ${signedNumber(after.food - before.food)}` +
        reportSuffix
    });

    // 自动存档只发生在 turn.end 成功后；失败不打断结算，只提示。
    if (activeSlot !== null) {
      void saveActiveSlot().then((saved) => {
        if (!saved.ok) {
          setToast({ tone: 'error', text: `结算完成，但自动存档失败：${saved.message}` });
        }
      });
    }
  };

  return (
    <>
      <header className="game-hud">
        <div className="hud-block">
          <span className="hud-label">势力</span>
          <strong>
            {faction?.name ?? '—'} · {ruler?.name ?? '—'}
          </strong>
        </div>
        <div className="hud-block">
          <span className="hud-label">时间</span>
          <strong>
            {game.date.year} 年 {game.date.month} 月 ·{' '}
            {SEASON_LABELS[seasonOfMonth(game.date.month)]}
          </strong>
          <span className="hud-sub">第 {turnIndex(game.date)} 回合</span>
        </div>
        <dl className="hud-resources">
          <div>
            <dt>金</dt>
            <dd>{formatNumber(totals.gold)}</dd>
          </div>
          <div>
            <dt>粮</dt>
            <dd>{formatNumber(totals.food)}</dd>
          </div>
          <div>
            <dt>人口</dt>
            <dd>{formatWan(totals.population)}</dd>
          </div>
          <div>
            <dt>兵力</dt>
            <dd>{formatNumber(totals.garrison)}</dd>
          </div>
          <div>
            <dt>声望</dt>
            <dd>{faction?.prestige ?? 0}</dd>
          </div>
          <div>
            <dt>民心</dt>
            <dd>{morale}</dd>
          </div>
        </dl>
        <div className="hud-block hud-settings">
          <span className="hud-label">历史惯性</span>
          <div className="chips" role="group" aria-label="历史惯性档位">
            {HISTORY_INERTIA_ORDER.map((level) => (
              <button
                key={level}
                type="button"
                className={historyInertia === level ? 'chip-button active' : 'chip-button'}
                aria-pressed={historyInertia === level}
                title={INERTIA_HINTS[level]}
                onClick={() => handleInertia(level)}
              >
                {INERTIA_LABELS[level]}
              </button>
            ))}
          </div>
        </div>
        <div className="hud-actions">
          {warningLabel !== '' && (
            <button
              type="button"
              className="hud-warning"
              aria-label={`结算警告：${warningLabel}`}
              title={critical.map((item) => item.message).join('\n')}
              onClick={() => setChecklistOpen(true)}
            >
              ⚠ {warningLabel}
            </button>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => void handleSave()}
            disabled={saving || activeSlot === null}
            title={activeSlot === null ? '未选择存档槽位' : '写入活跃槽位'}
          >
            {saving ? '保存中…' : '保存'}
          </button>
          <button type="button" className="ghost" onClick={handleLeave}>
            返回主菜单
          </button>
          <button type="button" className="primary" onClick={() => setChecklistOpen(true)}>
            结束回合
          </button>
        </div>
      </header>

      <div className="game-body">
        <nav className="game-nav" aria-label="主导航">
          {NAV_ITEMS.map((item, index) => {
            const enabled = index === 0 || index === 3 || index === 5;
            const active =
              (index === 0 && activeView === 'map' && ui.selectedCityId === null) ||
              (index === 3 && activeView === 'military') ||
              (index === 5 && activeView === 'policy');
            return (
              <button
                key={item}
                type="button"
                className={active ? 'active' : undefined}
                disabled={!enabled}
                title={
                  index === 0
                    ? '返回地图'
                    : index === 3
                      ? '军务：军团与编成'
                      : index === 5
                        ? '朝政：政策与法令'
                        : 'P3 后续面板逐步接入'
                }
                onClick={() => handleNav(index)}
              >
                {item}
              </button>
            );
          })}
        </nav>

        <main className="game-main">
          {activeView === 'policy' ? (
            <PolicyPanel />
          ) : activeView === 'military' ? (
            <MilitaryOverview />
          ) : (
            <section className="map-stage" aria-label="主地图面板">
              <div className="map-stage-head">
                <div>
                  <p className="eyebrow">主地图</p>
                  <p className="muted">
                    点击城池查看详情，悬停查看人口、驻军与城防；道路与河流图层可在右上角切换。
                  </p>
                </div>
                <span className="chip">
                  {data.cities.length} 城 · {data.factions.length} 势力
                </span>
              </div>

              {map ? (
                <GameMap
                  game={game}
                  map={map}
                  selectedCityId={ui.selectedCityId}
                  onSelectCity={handleSelectCity}
                />
              ) : (
                <p className="muted">地图数据未加载。</p>
              )}
            </section>
          )}
        </main>
      </div>

      {ui.selectedCityId !== null && (
        <CityDrawer cityId={ui.selectedCityId} onClose={handleCloseCity} />
      )}

      {checklist !== null && (
        <TurnChecklistDialog
          key={turnIndex(game.date)}
          open={checklistOpen}
          checklist={checklist}
          fromDate={game.date}
          nextDate={nextDate}
          onOpenChange={setChecklistOpen}
          onConfirm={handleEndTurn}
        />
      )}

      {battleReports.length > 0 && (
        <BattleReportDialog reports={battleReports} onClose={() => setBattleReports([])} />
      )}

      {toast !== null && (
        <div
          key={`${toast.tone}-${toast.text}`}
          className={`toast toast-${toast.tone}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
        >
          {toast.text}
        </div>
      )}

      <footer className={logOpen ? 'game-log expanded' : 'game-log'}>
        <button
          type="button"
          className="log-toggle"
          aria-expanded={logOpen}
          onClick={() => setLogOpen((open) => !open)}
        >
          日志
        </button>
        <span className="log-latest">{lastLog ? lastLog.text : '本月尚无记录'}</span>
        <span className="hud-sub">
          第 {turnIndex(game.date)} 回合 · 已载入 {Object.keys(game.cities).length} 城
        </span>
        {logOpen && (
          <ol className="log-list" aria-label="完整日志">
            {[...game.log].reverse().map((entry, index) => (
              <li key={`${entry.turn}-${index}`}>
                <span className="log-turn">第 {entry.turn} 回合</span>
                <span>{entry.text}</span>
              </li>
            ))}
          </ol>
        )}
      </footer>
    </>
  );
}
