/**
 * 游戏外壳（P1）：HUD、左侧导航、SVG 主地图、城池抽屉与结束回合流程。
 * P1-07 补齐：资源栏（含声望/民心）、结算警告、检查清单、toast 与可展开日志条。
 * P3-03 增加出征目标模式：军团详情 → 地图选目标 → 路线预览 → 确认出征。
 */
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { HISTORY_INERTIA_ORDER, historyInertiaOf } from '../../core/commands';
import { seasonOfMonth, type Season } from '../../core/economy';
import { turnIndex } from '../../core/log';
import { deriveThreats } from '../../core/threat';
import { marchPreview, marchTargetOptions } from '../../core/military';
import { listVacantPosts } from '../../core/offices';
import { deriveOutcome, outcomeHoldMessage } from '../../core/outcome';
import { advanceDate } from '../../core/turn';
import { buildTurnChecklist } from '../../core/turnChecklist';
import type { BattleReport, GameState, HistoryInertiaLevel } from '../../core/types';
import { formatNumber, formatWan } from '../format';
import GameMap, { type MarchMapConfig } from '../map/GameMap';
import MarchRoutePanel from '../map/MarchRoutePanel';
import EventDialog from '../event/EventDialog';
import BattleReportDialog from '../military/BattleReportDialog';
import CaptiveDialog from '../military/CaptiveDialog';
import Toast from '../common/Toast';
import Tooltip from '../common/Tooltip';
import Modal from '../common/Modal';
import { navigate } from '../router';
import { useGameStore } from '../store/gameStore';
import TurnChecklistDialog from './TurnChecklistDialog';
import { yieldToPaint } from './settleYield';
import EndgameDialog from './EndgameDialog';
import OnboardingBar from '../onboarding/OnboardingBar';
import { useOnboarding } from '../onboarding/useOnboarding';
import BatchDevelopDialog from '../city/BatchDevelopDialog';
import SceneBackground from '../background/SceneBackground';
import { prefetchCityBackgrounds } from '../background/backgroundProvider';
import { resolveGameBackground } from './gameBackground';

// 非地图面板按需加载（P4-07）：首屏只保留外壳 + SVG 地图，其余面板首次进入时才拉取对应 chunk。
const PolicyPanel = lazy(() => import('../policy/PolicyPanel'));
const PersonnelScreen = lazy(() => import('../personnel/PersonnelScreen'));
const MilitaryOverview = lazy(() => import('../military/MilitaryOverview'));
const DiplomacyPanel = lazy(() => import('../diplomacy/DiplomacyPanel'));
const CityDrawer = lazy(() => import('../city/CityDrawer'));
const HelpPanel = lazy(() => import('../help/HelpPanel'));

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

/** 定时自动存档间隔：1 分钟。只在有未落盘改动时真正写盘。 */
const AUTOSAVE_INTERVAL_MS = 60_000;
const AUTOSAVE_INTERVAL_LABEL = `${AUTOSAVE_INTERVAL_MS / 1000} 秒`;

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

/** 懒加载面板的骨架：复用现有 .panel 样式，避免首次进入时白屏。 */
function PanelSkeleton() {
  return (
    <section className="panel" aria-busy="true">
      <p className="panel-label">载入中</p>
      <h2>正在载入面板…</h2>
      <p className="muted">首次打开该面板需要加载脚本，请稍候。</p>
    </section>
  );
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
  const can = useGameStore((state) => state.can);
  const selectCity = useGameStore((state) => state.selectCity);
  const closeCityPanel = useGameStore((state) => state.closeCityPanel);
  const leaveGame = useGameStore((state) => state.leaveGame);
  const activeSlot = useGameStore((state) => state.activeSlot);
  const saveActiveSlot = useGameStore((state) => state.saveActiveSlot);
  const dirty = useGameStore((state) => state.dirty);

  const [checklistOpen, setChecklistOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [battleReports, setBattleReports] = useState<BattleReport[]>([]);
  const [captivesOpen, setCaptivesOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  // 结算中：遮罩 + 禁用 HUD 入口；规则层仍是一次 turn.end，不伪造分阶段进度。
  const [settling, setSettling] = useState(false);
  const settlingRef = useRef(false);
  const [sceneBackgroundUrl, setSceneBackgroundUrl] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<
    'map' | 'policy' | 'military' | 'diplomacy' | 'personnel' | 'help'
  >('map');
  const onboarding = useOnboarding();
  const [marchArmyId, setMarchArmyId] = useState<string | null>(null);
  const [marchTargetId, setMarchTargetId] = useState<string | null>(null);
  const [marchNotice, setMarchNotice] = useState<string | null>(null);

  // 背景地形：跟随当前选中的城池；未选中时用平原。内政/人事/军务等视图共用这一层背景。
  const backgroundTerrain =
    ui.selectedCityId === null
      ? 'plain'
      : (data?.cities.find((city) => city.id === ui.selectedCityId)?.terrain ?? 'plain');

  // 城池背景只有 4 张（合计 ≤1.2MB，本机分发），进局后空闲预取，切城不再等网络。
  useEffect(() => {
    prefetchCityBackgrounds();
  }, []);

  // 定时自动存档：只在有未落盘改动时写盘，成功不打扰玩家，失败才提示。
  useEffect(() => {
    if (activeSlot === null) {
      return;
    }
    const timer = window.setInterval(() => {
      if (settlingRef.current) {
        return;
      }
      const state = useGameStore.getState();
      if (!state.dirty || state.activeSlot === null) {
        return;
      }
      void state.saveActiveSlot().then((saved) => {
        if (!saved.ok) {
          setToast({ tone: 'error', text: `自动保存失败：${saved.message}` });
        }
      });
    }, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeSlot]);

  // 关闭/刷新页面时的原生提示：只有存在未保存改动才挂监听，已存档时不打扰。
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const checklist = useMemo(
    () => (game && data ? buildTurnChecklist(game, data.balance) : null),
    [game, data]
  );

  // 空缺徽标：与人事面板同源（listVacantPosts），统计「可任命空缺」＝中央官职空位 + 空太守位。
  // assertValid 已保证 governorId 非空即有效（存活、属本势力、就在本城），因此在合法状态下
  // 它与 checklist.vacantGovernor（走 validGovernorOf）等价；后者是对结算中间态的防御口径，
  // 两者不要互相替换，也不要为了「看起来统一」去改其中一处。
  const vacantPostCount = useMemo(
    () => (game && data ? listVacantPosts(game, game.playerFactionId, data.balance).length : 0),
    [game, data]
  );

  // 终局是 cities 的派生事实（P4-13）：只算一次，供弹窗与 HUD 禁用原因共用。
  const outcome = useMemo(() => (game ? deriveOutcome(game) : null), [game]);

  // 敌军来袭（P5-03/F3）：纯派生，不写状态；HUD 与地图告警环共用同一份结果。
  const threats = useMemo(() => (game ? deriveThreats(game) : []), [game]);
  const threatCityIds = useMemo(() => threats.map((threat) => threat.toCityId), [threats]);

  const marchArmy = game !== null && marchArmyId !== null ? game.armies[marchArmyId] : undefined;
  const marchOptions = useMemo(() => {
    if (!game || marchArmyId === null) {
      return [];
    }
    return marchTargetOptions(game, game.playerFactionId, marchArmyId);
  }, [game, marchArmyId]);

  const eventOffers = useMemo(() => {
    if (game === null) {
      return [];
    }
    return game.pendingEvents.filter(
      (event) => event.eventId === 'event.offer' && typeof event.payload?.eventId === 'string'
    );
  }, [game]);
  const nextEventId =
    eventOffers[0]?.payload?.eventId !== undefined ? String(eventOffers[0].payload.eventId) : null;

  // 背景场景：战报 > 终局 > 事件 > 外交 > 城池，规则集中在纯函数里，便于单测锁定优先级。
  const gameBackground = useMemo(() => {
    const report = battleReports[0];
    const battleCity =
      report === undefined ? undefined : data?.cities.find((city) => city.id === report.cityId);
    return resolveGameBackground({
      battleCityTerrain: report === undefined ? null : (battleCity?.terrain ?? 'plain'),
      outcomeKind: outcome?.kind ?? null,
      eventId: eventOpen ? nextEventId : null,
      activeView,
      cityTerrain: backgroundTerrain
    });
  }, [battleReports, data, outcome, eventOpen, nextEventId, activeView, backgroundTerrain]);

  // 新事件出现时自动弹出；玩家点“稍后处理”后，可用 HUD 的事件按钮重新打开。
  useEffect(() => {
    if (nextEventId !== null) {
      setEventOpen(true);
    }
  }, [nextEventId]);

  const marchPreviewResult = useMemo(() => {
    if (!game || !data || marchArmyId === null || marchTargetId === null) {
      return null;
    }
    return marchPreview(game, game.playerFactionId, marchArmyId, marchTargetId, data.balance);
  }, [game, data, marchArmyId, marchTargetId]);

  const marchConfig = useMemo<MarchMapConfig | null>(() => {
    if (!game || marchArmy === undefined) {
      return null;
    }
    const selected = marchOptions.find((option) => option.cityId === marchTargetId);
    return {
      originCityId: marchArmy.fromCityId,
      targetCityId: marchTargetId,
      routeCityIds: selected?.route ?? [],
      targets: marchOptions,
      onPickTarget: (cityId) => {
        setMarchTargetId(cityId);
        setMarchNotice(null);
      },
      onCancel: () => {
        setMarchArmyId(null);
        setMarchTargetId(null);
        setMarchNotice(null);
      }
    };
  }, [game, marchArmy, marchOptions, marchTargetId]);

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

  // 目标模式下军团消失（解散/被灭）时立即退出，避免预览指向不存在的军团。
  useEffect(() => {
    if (marchArmyId !== null && (game === null || game.armies[marchArmyId] === undefined)) {
      setMarchArmyId(null);
      setMarchTargetId(null);
      setMarchNotice(null);
    }
  }, [game, marchArmyId]);

  // Esc 与右键等价：都退出目标模式，不发送任何命令。
  useEffect(() => {
    if (marchArmyId === null) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      setMarchArmyId(null);
      setMarchTargetId(null);
      setMarchNotice(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [marchArmyId]);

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

  // 多条来袭只取最近一条展示，其余折算成计数；完整列表放在 title 里。
  const nearestThreat = threats[0];
  const threatTargetName =
    nearestThreat === undefined
      ? ''
      : (game.cities[nearestThreat.toCityId]?.name ?? nearestThreat.toCityId);
  const threatLines = threats.map((threat) => {
    const cityName = game.cities[threat.toCityId]?.name ?? threat.toCityId;
    return `${threat.factionName} → ${cityName}，${threat.hops} 月后抵达（兵力 ${formatNumber(threat.troops)}）`;
  });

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

  const leaveToMenu = (): void => {
    leaveGame();
    navigate({ name: 'menu' });
  };

  const handleLeave = (): void => {
    // 有未落盘改动时先确认，避免玩家以为自动存档已经覆盖当前操作。
    if (dirty) {
      setExitOpen(true);
      return;
    }
    leaveToMenu();
  };

  const handleExitSave = async (): Promise<void> => {
    setSaving(true);
    const result = await saveActiveSlot();
    setSaving(false);
    if (!result.ok) {
      setToast({ tone: 'error', text: `保存失败：${result.message}` });
      return;
    }
    setExitOpen(false);
    leaveToMenu();
  };

  const handleExitDiscard = (): void => {
    setExitOpen(false);
    leaveToMenu();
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
    // 切换左侧面板即离开地图目标模式，避免目标态残留到其他面板或下次回图。
    setMarchArmyId(null);
    setMarchTargetId(null);
    setMarchNotice(null);
    if (index === 0) {
      setActiveView('map');
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      return;
    }
    if (index === 1) {
      setActiveView('map');
      const capitalId =
        faction === undefined ? null : (game.officers[faction.rulerId]?.cityId ?? null);
      const targetId = capitalId ?? ownedCities[0]?.id ?? null;
      if (targetId !== null) {
        handleSelectCity(targetId);
      }
      return;
    }
    if (index === 2) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('personnel');
    }
    if (index === 3) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('military');
    }
    if (index === 4) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('diplomacy');
    }
    if (index === 5) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('policy');
    }
    if (index === 6) {
      if (ui.selectedCityId !== null) {
        handleCloseCity();
      }
      setActiveView('help');
    }
  };

  /** 帮助面板「重看首月引导」：回到地图并重置引导进度（P4-11）。 */
  const handleRestartOnboarding = (): void => {
    if (ui.selectedCityId !== null) {
      handleCloseCity();
    }
    setActiveView('map');
    onboarding.restart();
  };

  /** 军团卡片“出征”：切回地图并进入目标模式，不打开城池抽屉。 */
  const handleStartMarch = (armyId: string): void => {
    setActiveView('map');
    if (ui.selectedCityId !== null) {
      handleCloseCity();
    }
    setMarchArmyId(armyId);
    setMarchTargetId(null);
    setMarchNotice(null);
  };

  const handleCancelMarch = (): void => {
    setMarchArmyId(null);
    setMarchTargetId(null);
    setMarchNotice(null);
  };

  const handleConfirmMarch = (): void => {
    if (marchArmyId === null || marchTargetId === null) {
      return;
    }
    const targetName = game.cities[marchTargetId]?.name ?? marchTargetId;
    const leaderName =
      marchArmy === undefined
        ? '军团'
        : (game.officers[marchArmy.leaderId]?.name ?? marchArmy.leaderId);
    const result = dispatch({
      type: 'army.march',
      armyId: marchArmyId,
      targetCityId: marchTargetId
    });
    if (!result.ok) {
      setMarchNotice(`${result.code} · ${result.message}`);
      return;
    }
    setToast({ tone: 'success', text: `${leaderName}军已出征${targetName}，月底抵达` });
    handleCancelMarch();
  };

  const marchAvailability =
    marchArmyId !== null && marchTargetId !== null
      ? can({ type: 'army.march', armyId: marchArmyId, targetCityId: marchTargetId })
      : { ok: false as const, code: 'E_INVALID_TARGET' as const, message: '请选择出征目标' };
  const marchLeaderName =
    marchArmy === undefined
      ? '军团'
      : (game.officers[marchArmy.leaderId]?.name ?? marchArmy.leaderId);
  const marchOriginName =
    marchArmy === undefined
      ? ''
      : (game.cities[marchArmy.fromCityId]?.name ?? marchArmy.fromCityId);
  const marchRouteNames =
    marchPreviewResult !== null && marchPreviewResult.ok
      ? marchPreviewResult.preview.route.map((cityId) => game.cities[cityId]?.name ?? cityId)
      : [];

  const handleOpenCaptives = (): void => {
    setBattleReports([]);
    setCaptivesOpen(true);
  };

  /**
   * 结束回合：先上“正在结算”遮罩，让出一帧后再跑同步结算。
   * `turn.end` 仍是唯一一次 execute（规则层不可拆），因此只展示“结算中”而不伪造 1/4 进度。
   */
  const handleEndTurn = async (): Promise<void> => {
    if (settlingRef.current) {
      return;
    }
    settlingRef.current = true;
    setSettling(true);
    await yieldToPaint();
    try {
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
    } finally {
      settlingRef.current = false;
      setSettling(false);
    }
  };

  return (
    <>
      <SceneBackground
        scene={gameBackground.scene}
        context={gameBackground.context}
        onLoaded={setSceneBackgroundUrl}
      />
      <header className="game-hud" aria-busy={settling}>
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
          <Tooltip content="史实只作限时目标权重：档位越高，AI 越倾向攻打史实目标；条件被破坏后该锚点永久失效，也不会凭空刷兵。">
            <span className="hud-label">历史惯性</span>
          </Tooltip>
          <div className="chips" role="group" aria-label="历史惯性档位">
            {HISTORY_INERTIA_ORDER.map((level) => (
              <button
                key={level}
                type="button"
                className={historyInertia === level ? 'chip-button active' : 'chip-button'}
                aria-pressed={historyInertia === level}
                disabled={settling}
                title={settling ? '结算中，暂不可修改' : INERTIA_HINTS[level]}
                onClick={() => handleInertia(level)}
              >
                {INERTIA_LABELS[level]}
              </button>
            ))}
          </div>
        </div>
        <div className="hud-actions">
          {nearestThreat !== undefined && (
            <button
              type="button"
              className="hud-threat"
              aria-label={`敌军来袭：${nearestThreat.factionName} → ${threatTargetName}`}
              title={threatLines.join('\n')}
              disabled={settling}
              onClick={() => handleSelectCity(nearestThreat.toCityId)}
            >
              ⚠ 敌军来袭：{nearestThreat.factionName} → {threatTargetName}，{nearestThreat.hops}{' '}
              月后抵达（兵力 {formatNumber(nearestThreat.troops)}）
              {threats.length > 1 && ` · 另 ${threats.length - 1} 路`}
            </button>
          )}
          {warningLabel !== '' && (
            <Tooltip content={critical.map((item) => item.message).join('\n')}>
              <button
                type="button"
                className="hud-warning"
                aria-label={`结算警告：${warningLabel}`}
                disabled={settling}
                title={settling ? '正在结算本月…' : undefined}
                onClick={() => setChecklistOpen(true)}
              >
                ⚠ {warningLabel}
              </button>
            </Tooltip>
          )}
          {eventOffers.length > 0 && (
            <button
              type="button"
              className="ghost"
              onClick={() => setEventOpen(true)}
              disabled={settling}
              title={settling ? '正在结算本月…' : '打开待处理事件'}
            >
              事件 {eventOffers.length}
            </button>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => setBatchOpen(true)}
            disabled={settling || outcome !== null}
            title={
              settling
                ? '正在结算本月…'
                : outcome !== null
                  ? outcomeHoldMessage(outcome)
                  : '批量执行同一内政指令'
            }
          >
            批量
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => void handleSave()}
            disabled={settling || saving || activeSlot === null}
            title={
              settling
                ? '正在结算本月…'
                : saving
                  ? '正在保存…'
                  : activeSlot === null
                    ? '未选择存档槽位'
                    : '写入活跃槽位'
            }
          >
            {saving ? '保存中…' : '保存'}
          </button>
          <button
            type="button"
            className="ghost"
            onClick={handleLeave}
            disabled={settling}
            title={settling ? '正在结算本月…' : undefined}
          >
            返回主菜单
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => setChecklistOpen(true)}
            disabled={settling || outcome !== null}
            title={
              settling
                ? '正在结算本月…'
                : outcome !== null
                  ? outcomeHoldMessage(outcome)
                  : undefined
            }
          >
            结束回合
          </button>
        </div>
      </header>

      <div className="game-body">
        <nav className="game-nav" aria-label="主导航">
          {NAV_ITEMS.map((item, index) => {
            // P4-11：7 项全部接入，不再有禁用项；新增导航项时在这里补对应视图。
            const active =
              (index === 0 && activeView === 'map' && ui.selectedCityId === null) ||
              (index === 1 && activeView === 'map' && ui.selectedCityId !== null) ||
              (index === 2 && activeView === 'personnel') ||
              (index === 3 && activeView === 'military') ||
              (index === 4 && activeView === 'diplomacy') ||
              (index === 5 && activeView === 'policy') ||
              (index === 6 && activeView === 'help');
            return (
              <button
                key={item}
                type="button"
                className={active ? 'active' : undefined}
                title={
                  index === 0
                    ? '返回地图'
                    : index === 1
                      ? '内政：打开君主所在城'
                      : index === 2
                        ? `人事：文武百官、在野与俘虏${
                            vacantPostCount > 0 ? `（${vacantPostCount} 个可任命空缺）` : ''
                          }`
                        : index === 3
                          ? '军务：军团与编成'
                          : index === 4
                            ? '外交：关系、动作与条约'
                            : index === 5
                              ? '朝政：政策与法令'
                              : '图鉴：首月引导与规则速查'
                }
                onClick={() => handleNav(index)}
              >
                {item}
                {index === 2 && vacantPostCount > 0 && (
                  // aria-hidden：徽标数字若进入可访问名，会把导航按钮的名字变成「人事 3」，
                  // 破坏既有的 name: '人事' 选择器。空缺含义由按钮 title 承担。
                  <span className="nav-badge" aria-hidden="true">
                    {vacantPostCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <Suspense fallback={<PanelSkeleton />}>
          <main className="game-main">
            {activeView === 'help' ? (
              <HelpPanel onRestartOnboarding={handleRestartOnboarding} />
            ) : activeView === 'policy' ? (
              <PolicyPanel />
            ) : activeView === 'personnel' ? (
              <PersonnelScreen />
            ) : activeView === 'military' ? (
              <MilitaryOverview
                onStartMarch={handleStartMarch}
                onOpenCaptives={handleOpenCaptives}
              />
            ) : activeView === 'diplomacy' ? (
              <DiplomacyPanel />
            ) : (
              <section className="map-stage" aria-label="主地图面板">
                {onboarding.visible && <OnboardingBar onboarding={onboarding} />}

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

                {marchArmyId !== null && (
                  <div className="target-mode-bar" role="status" aria-label="出征目标模式">
                    <span>
                      请选择出征目标：{marchLeaderName}军自{marchOriginName}出发，点击高亮城池；
                      不可达城池灰显，右键或 Esc 取消。
                    </span>
                    <button type="button" className="ghost" onClick={handleCancelMarch}>
                      取消出征
                    </button>
                  </div>
                )}

                {marchNotice !== null && (
                  <p className="error" role="alert">
                    {marchNotice}
                  </p>
                )}

                {map ? (
                  <div
                    className={
                      marchArmyId !== null ? 'map-stage-body march-active' : 'map-stage-body'
                    }
                  >
                    <GameMap
                      game={game}
                      map={map}
                      selectedCityId={ui.selectedCityId}
                      onSelectCity={handleSelectCity}
                      march={marchConfig}
                      threatCityIds={threatCityIds}
                      backgroundUrl={sceneBackgroundUrl}
                    />
                    {marchPreviewResult !== null && marchPreviewResult.ok && (
                      <MarchRoutePanel
                        preview={marchPreviewResult.preview}
                        routeNames={marchRouteNames}
                        leaderName={marchLeaderName}
                        availability={marchAvailability}
                        onConfirm={handleConfirmMarch}
                        onCancel={handleCancelMarch}
                      />
                    )}
                  </div>
                ) : (
                  <p className="muted">地图数据未加载。</p>
                )}
              </section>
            )}
          </main>
        </Suspense>

        {/* 抽屉单独 Suspense：首次加载抽屉 chunk 时不替换地图/面板主体（P4-07 探针长帧）。 */}
        {ui.selectedCityId !== null && (
          <Suspense fallback={null}>
            <CityDrawer cityId={ui.selectedCityId} onClose={handleCloseCity} />
          </Suspense>
        )}
      </div>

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
        <BattleReportDialog
          reports={battleReports}
          onClose={() => setBattleReports([])}
          onOpenCaptives={handleOpenCaptives}
        />
      )}

      {/* 终局排在战报之后：最后一战要先解释清楚，再看结局；终局后不再打扰事件。 */}
      {outcome !== null && battleReports.length === 0 && (
        <EndgameDialog outcome={outcome} onLeave={handleLeave} />
      )}

      {eventOpen && battleReports.length === 0 && outcome === null && nextEventId !== null && (
        <EventDialog
          key={nextEventId}
          eventId={nextEventId}
          queueCount={eventOffers.length}
          onResolved={(eventId) => setToast({ tone: 'success', text: `事件已处理：${eventId}` })}
          onClose={() => setEventOpen(false)}
        />
      )}

      <CaptiveDialog open={captivesOpen} onOpenChange={setCaptivesOpen} />

      <Modal
        open={exitOpen}
        onOpenChange={setExitOpen}
        title="有未保存的进度"
        description="返回主菜单会丢失上次保存之后的操作。"
        footer={
          <>
            <button type="button" className="ghost" onClick={() => setExitOpen(false)}>
              取消
            </button>
            <button type="button" className="danger" onClick={handleExitDiscard} disabled={saving}>
              直接返回
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void handleExitSave()}
              disabled={saving || activeSlot === null}
              title={activeSlot === null ? '未选择存档槽位' : undefined}
            >
              {saving ? '保存中…' : '保存并返回'}
            </button>
          </>
        }
      >
        <p className="muted">
          自动存档每 {AUTOSAVE_INTERVAL_LABEL}
          检查一次，有未保存改动才会写盘；当前仍有改动未写入槽位，建议先保存再离开。
        </p>
      </Modal>

      <BatchDevelopDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        onDone={(text, tone) => setToast({ tone, text })}
      />

      {settling && (
        <div className="settle-overlay" role="status" aria-live="assertive" aria-busy="true">
          <div className="settle-box">
            <span className="settle-spinner" aria-hidden="true" />
            <p className="settle-title">正在结算本月…</p>
            <p className="muted">经济 · AI · 行军 · 事件一次结算，完成前请稍候。</p>
          </div>
        </div>
      )}

      {toast !== null && (
        <Toast key={`${toast.tone}-${toast.text}`} tone={toast.tone}>
          {toast.text}
        </Toast>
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
