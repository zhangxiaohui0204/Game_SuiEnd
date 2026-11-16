/** 主菜单（P1-10c）：宿主与数据状态 + 3 个存档槽位（有档续玩 / 空槽开新局 / 删除）。
 * P4-06 起：摘要版本高于当前时禁用“继续”，读档失败按 too-new / corrupt 在卡片内联提示。
 * P5-03/F5：开新局前可选势力，卡片数据全部由 factions/cities/officers 派生。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { SAVE_VERSION, type SaveFailureKind } from '../../core/save';
import { seasonOfMonth, type Season } from '../../core/economy';
import { DEFAULT_SEED, useGameStore } from '../store/gameStore';
import { SAVE_SLOTS, type SaveSlot, type SlotEntry, type SlotSummary } from '../save/saveApi';
import { useHostHealth } from '../hooks/useHostHealth';
import { navigate } from '../router';
import SceneBackground from '../background/SceneBackground';

/** 势力卡片展示数据：只从已校验的游戏数据派生，不写死任何势力。 */
interface FactionCard {
  id: string;
  name: string;
  rulerName: string;
  color: string;
  prestige: number;
  cityCount: number;
}

const SLOT_LABELS: Record<SaveSlot, string> = {
  slot1: '槽位 1',
  slot2: '槽位 2',
  slot3: '槽位 3'
};

function formatPlaytime(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

function SlotCard({
  entry,
  index,
  factionColor,
  busy,
  disabled,
  confirming,
  versionTooNew,
  failure,
  onEnter,
  onDelete,
  onCancelDelete
}: {
  entry: SlotEntry;
  index: number;
  factionColor: string;
  busy: boolean;
  disabled: boolean;
  confirming: boolean;
  /** 摘要版本高于当前游戏支持的版本：禁用“继续”，只允许删除重开。 */
  versionTooNew: boolean;
  /** 本槽位读档失败种类与原因；失败提示内联在卡片而不是全局错误行。 */
  failure: { kind: SaveFailureKind | null; message: string } | null;
  onEnter: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
}) {
  const label = SLOT_LABELS[entry.slot];
  const occupied = entry.exists;
  const summary = entry.exists && 'summary' in entry ? entry.summary : null;
  const summaryMissing = entry.exists && 'summaryMissing' in entry;

  return (
    <article className={occupied ? 'slot-card occupied' : 'slot-card'}>
      <p className="slot-index">
        {String(index + 1).padStart(2, '0')} · {label}
      </p>

      {summary !== null && (
        <>
          <h3>{summary.meta.factionName}</h3>
          <p className="slot-date">
            {summary.meta.date.year} 年 {summary.meta.date.month} 月 · 第 {summary.meta.turnCount}{' '}
            回合
          </p>
          <p className="muted">已游玩 {formatPlaytime(summary.meta.playtimeSec)}</p>
          <div className="slot-thumb" style={{ borderColor: factionColor }}>
            {summary.meta.thumbnail !== '' ? (
              <img
                src={summary.meta.thumbnail}
                alt={`${summary.meta.factionName} 存档截图`}
                width="240"
                height="135"
              />
            ) : (
              <span style={{ color: factionColor }}>{summary.meta.factionName}</span>
            )}
          </div>
        </>
      )}

      {summaryMissing && (
        <>
          <h3>摘要缺失</h3>
          <p className="slot-warning">存档本体存在，但摘要文件损坏；可删除后重新开新局。</p>
        </>
      )}

      {versionTooNew && summary !== null && (
        <p className="slot-warning">
          存档版本 v{summary.version} 高于当前游戏支持的 v{SAVE_VERSION}
          ；请升级游戏，或删除该档后重开。
        </p>
      )}

      {failure !== null && (
        <p className="slot-warning" role="alert">
          {failure.kind === 'too-new'
            ? '存档来自更新版本，当前游戏无法读取；可删除后重开新局。'
            : failure.kind === 'corrupt'
              ? `存档损坏：${failure.message}；可删除后重开新局。`
              : // 非存档本身的问题（如宿主不可用、写档失败）：只显示原因，不误报为损坏。
                failure.message}
        </p>
      )}

      {!occupied && (
        <>
          <h3>空槽位</h3>
          <p className="muted">选择此槽位从 617 年正月开新局。</p>
        </>
      )}

      <div className="slot-actions">
        {summary !== null && (
          <button
            type="button"
            className="primary"
            aria-label={`继续槽位 ${index + 1}`}
            disabled={busy || disabled || versionTooNew}
            title={
              busy
                ? '正在读取存档…'
                : disabled
                  ? '存档数据尚未就绪'
                  : versionTooNew
                    ? `存档版本高于当前游戏支持的 v${SAVE_VERSION}`
                    : undefined
            }
            onClick={onEnter}
          >
            {busy ? '读取中…' : '继续'}
          </button>
        )}
        {!occupied && (
          <button
            type="button"
            className="primary"
            aria-label={`在槽位 ${index + 1} 开新局`}
            disabled={busy || disabled}
            title={busy ? '正在创建存档…' : disabled ? '存档数据尚未就绪' : undefined}
            onClick={onEnter}
          >
            {busy ? '创建中…' : '开新局'}
          </button>
        )}
        {occupied &&
          (confirming ? (
            <>
              <button
                type="button"
                className="ghost"
                aria-label={`确认删除槽位 ${index + 1}`}
                disabled={busy || disabled}
                title={busy ? '正在删除…' : disabled ? '存档数据尚未就绪' : undefined}
                onClick={onDelete}
              >
                {busy ? '删除中…' : '确认删除'}
              </button>
              <button type="button" className="ghost" onClick={onCancelDelete}>
                取消
              </button>
            </>
          ) : (
            <button
              type="button"
              className="ghost"
              aria-label={`删除槽位 ${index + 1}`}
              disabled={busy || disabled}
              title={busy ? '正在处理…' : disabled ? '存档数据尚未就绪' : undefined}
              onClick={onDelete}
            >
              删除
            </button>
          ))}
      </div>
    </article>
  );
}

export default function MainMenu() {
  const { probe, check } = useHostHealth();
  const status = useGameStore((state) => state.status);
  const error = useGameStore((state) => state.error);
  const data = useGameStore((state) => state.data);
  const map = useGameStore((state) => state.map);
  const game = useGameStore((state) => state.game);
  const saveSlots = useGameStore((state) => state.saveSlots);
  const savesStatus = useGameStore((state) => state.savesStatus);
  const saveError = useGameStore((state) => state.saveError);
  const bootstrap = useGameStore((state) => state.bootstrap);
  const refreshSaves = useGameStore((state) => state.refreshSaves);

  // 主菜单背景跟随最近更新的存档季节；没有任何存档时用剧本开局的冬季。
  const backgroundSeason = useMemo<Season>(() => {
    const summaries: SlotSummary[] = (saveSlots ?? []).flatMap((entry) =>
      entry.exists && 'summary' in entry ? [entry.summary] : []
    );
    const latest = summaries.reduce<SlotSummary | null>(
      (best, summary) => (best === null || summary.updatedAt > best.updatedAt ? summary : best),
      null
    );
    return latest === null ? 'winter' : seasonOfMonth(latest.meta.date.month);
  }, [saveSlots]);
  const enterSlot = useGameStore((state) => state.enterSlot);
  const deleteSaveSlot = useGameStore((state) => state.deleteSaveSlot);

  const [busySlot, setBusySlot] = useState<SaveSlot | null>(null);
  const [confirmSlot, setConfirmSlot] = useState<SaveSlot | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // 默认唐；只在空槽位开新局时生效，读档以存档内势力为准。
  const [factionId, setFactionId] = useState('tang');
  // 读档失败按槽位记录，提示内联在对应卡片，避免与列表错误混淆。
  const [slotFailure, setSlotFailure] = useState<{
    slot: SaveSlot;
    kind: SaveFailureKind | null;
    message: string;
  } | null>(null);
  // ref 防止双击在第一帧禁用生效前重复进入槽位 / 重复删除。
  const actionBusyRef = useRef(false);

  const ready = status === 'ready' && data !== null;
  const mapNodeCount = map ? Object.keys(map.cities).length : 0;

  // 君主名取 officers，城池数由 cities 统计，其余字段取 factions；不写死任何势力。
  const factionCards = useMemo<FactionCard[]>(() => {
    if (data === null) {
      return [];
    }
    const rulerNames = new Map(data.officers.map((officer) => [officer.id, officer.name]));
    const cityCounts = new Map<string, number>();
    for (const city of data.cities) {
      cityCounts.set(city.factionId, (cityCounts.get(city.factionId) ?? 0) + 1);
    }
    return data.factions.map((faction) => ({
      id: faction.id,
      name: faction.name,
      rulerName: rulerNames.get(faction.rulerId) ?? faction.rulerId,
      color: faction.color,
      prestige: faction.prestige,
      cityCount: cityCounts.get(faction.id) ?? 0
    }));
  }, [data]);

  // 列表未就绪时保留默认唐；数据里没有唐时退回第一项，保证显示与开局一致。
  const selectedFaction =
    factionCards.find((card) => card.id === factionId) ?? factionCards[0] ?? null;

  useEffect(() => {
    void refreshSaves();
  }, [refreshSaves]);

  const handleEnter = async (slot: SaveSlot): Promise<void> => {
    if (actionBusyRef.current) {
      return;
    }
    actionBusyRef.current = true;
    setActionError(null);
    setConfirmSlot(null);
    setSlotFailure(null);
    setBusySlot(slot);
    try {
      const result = await enterSlot(slot, {
        seed: DEFAULT_SEED,
        playerFactionId: selectedFaction?.id
      });
      if (!result.ok) {
        setSlotFailure({ slot, kind: result.kind ?? null, message: result.message });
        return;
      }
      navigate({ name: 'game' });
    } finally {
      actionBusyRef.current = false;
      setBusySlot(null);
    }
  };

  const handleDelete = async (slot: SaveSlot): Promise<void> => {
    if (confirmSlot !== slot) {
      setConfirmSlot(slot);
      setActionError(null);
      return;
    }
    if (actionBusyRef.current) {
      return;
    }
    actionBusyRef.current = true;
    setBusySlot(slot);
    try {
      const result = await deleteSaveSlot(slot);
      setConfirmSlot(null);
      if (!result.ok) {
        setActionError(result.message);
        return;
      }
      // 删除后该槽位回到空槽，旧的内联失败提示必须一并清掉。
      setSlotFailure((current) => (current !== null && current.slot === slot ? null : current));
    } finally {
      actionBusyRef.current = false;
      setBusySlot(null);
    }
  };

  const factionColorOf = (id: string): string =>
    data?.factions.find((faction) => faction.id === id)?.color ?? '#c8a86a';

  return (
    <>
      <SceneBackground scene="main" context={{ season: backgroundSeason }} />
      <header className="topbar">
        <div>
          <p className="eyebrow">大业十三年 · 617 正月</p>
          <h1>隋末·天下</h1>
        </div>
        <div className={`status status-${probe.state}`}>
          <span className="status-dot" />
          {probe.state === 'loading' && '正在连接宿主'}
          {probe.state === 'ok' && '宿主已连接'}
          {probe.state === 'error' && '宿主未连接'}
        </div>
      </header>

      <main>
        <section className="hero">
          <div>
            <p className="eyebrow">隋末群雄 · 617</p>
            <h2>四十城起兵，合纵连横定天下。</h2>
            <p className="lede">
              唐、郑、夏、隋、魏、吴六势力并立，八十名武将同场。选择一个存档槽位开始新局，
              或读取已有存档继续；结束回合后会自动写回活跃槽位。
            </p>
            <div className="actions">
              {game && (
                <button type="button" className="ghost" onClick={() => navigate({ name: 'game' })}>
                  继续当前对局
                </button>
              )}
              <button type="button" className="ghost" onClick={check}>
                重新检查宿主
              </button>
            </div>
            <p className="muted">
              固定种子 {DEFAULT_SEED}：同一局的操作序列可复现，便于回归与调试。
            </p>
          </div>

          <aside className="panel">
            <p className="panel-label">数据与地图</p>
            {status === 'loading' && (
              <p className="muted">正在加载城池、武将、平衡系数与地图数据…</p>
            )}
            {status === 'error' && (
              <>
                <p className="error">{error ?? '数据加载失败'}</p>
                <button type="button" className="ghost" onClick={() => void bootstrap()}>
                  重试加载
                </button>
              </>
            )}
            {ready && data && (
              <dl className="facts">
                <div>
                  <dt>城池</dt>
                  <dd>{data.cities.length}</dd>
                </div>
                <div>
                  <dt>势力</dt>
                  <dd>{data.factions.length}</dd>
                </div>
                <div>
                  <dt>武将</dt>
                  <dd>{data.officers.length}</dd>
                </div>
                <div>
                  <dt>地图节点</dt>
                  <dd>{mapNodeCount}</dd>
                </div>
              </dl>
            )}
            <p className="muted">
              宿主：{probe.state === 'ok' ? `v${probe.data.version}` : '未连接'}
              {probe.state === 'error' && `（${probe.message}）`}
            </p>
            {probe.state === 'ok' && probe.data.saveDir !== undefined && (
              <p className="muted save-path">存档：{probe.data.saveDir}</p>
            )}
          </aside>
        </section>

        <section className="faction-select" aria-label="选择势力">
          <div className="save-slots-head">
            <div>
              <p className="eyebrow">开始新局</p>
              <h2>选择势力</h2>
            </div>
            <span className="chip" role="status">
              {selectedFaction === null
                ? '势力数据加载中'
                : `已选 ${selectedFaction.name} · ${selectedFaction.rulerName}`}
            </span>
          </div>

          {factionCards.length > 0 ? (
            <div className="faction-grid" role="radiogroup" aria-label="可选势力">
              {factionCards.map((card) => {
                const selected = selectedFaction?.id === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={selected ? 'faction-card selected' : 'faction-card'}
                    style={{ borderLeftColor: card.color }}
                    title={`以${card.name}开局：君主 ${card.rulerName}，${card.cityCount} 城`}
                    onClick={() => setFactionId(card.id)}
                  >
                    <span className="faction-name" style={{ color: card.color }}>
                      {card.name}
                    </span>
                    <span className="faction-ruler">{card.rulerName}</span>
                    <span className="faction-facts">
                      {card.cityCount} 城 · 声望 {card.prestige}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted">势力数据加载后可选择开局势力。</p>
          )}

          <p className="muted">所选势力只用于空槽位开新局；读取已有存档时以存档内势力为准。</p>
        </section>

        <section className="save-slots" aria-label="存档槽位">
          <div className="save-slots-head">
            <div>
              <p className="eyebrow">存档</p>
              <h2>选择槽位</h2>
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => void refreshSaves()}
              disabled={savesStatus === 'loading'}
              title={savesStatus === 'loading' ? '正在刷新存档列表…' : undefined}
            >
              {savesStatus === 'loading' ? '刷新中…' : '刷新存档'}
            </button>
          </div>

          {savesStatus === 'loading' && saveSlots === null && (
            <p className="muted">正在读取存档槽位…</p>
          )}
          {savesStatus === 'error' && <p className="error">{saveError ?? '读取存档列表失败'}</p>}
          {actionError !== null && <p className="error">{actionError}</p>}

          {saveSlots !== null && (
            <div className="slot-grid">
              {saveSlots.map((entry, index) => (
                <SlotCard
                  key={entry.slot}
                  entry={entry}
                  index={index}
                  factionColor={
                    entry.exists && 'summary' in entry
                      ? factionColorOf(entry.summary.meta.factionId)
                      : '#c8a86a'
                  }
                  busy={busySlot === entry.slot}
                  disabled={!ready}
                  confirming={confirmSlot === entry.slot}
                  versionTooNew={
                    entry.exists && 'summary' in entry && entry.summary.version > SAVE_VERSION
                  }
                  failure={
                    slotFailure !== null && slotFailure.slot === entry.slot
                      ? { kind: slotFailure.kind, message: slotFailure.message }
                      : null
                  }
                  onEnter={() => void handleEnter(entry.slot)}
                  onDelete={() => void handleDelete(entry.slot)}
                  onCancelDelete={() => setConfirmSlot(null)}
                />
              ))}
            </div>
          )}
          <p className="muted">
            固定 3 个槽位（{SAVE_SLOTS.join(' / ')}）。删除需要二次确认，仅主菜单可用。
          </p>
        </section>

        <section className="cards" aria-label="当前范围">
          <article className="card">
            <p className="card-index">01</p>
            <h3>四十城开局</h3>
            <p>唐/郑/夏/隋/魏/吴六势力、八十将，40 城全连通，617 年正月开局。</p>
          </article>
          <article className="card">
            <p className="card-index">02</p>
            <h3>九条内政</h3>
            <p>开垦、兴商、修城、征兵、练兵、赈济、巡查、兴学、屯田，每城每月一条。</p>
          </article>
          <article className="card">
            <p className="card-index">03</p>
            <h3>确定性回放</h3>
            <p>随机数只来自 GameState.rng；预览与结算同源，固定种子可复现。</p>
          </article>
        </section>
      </main>
    </>
  );
}
