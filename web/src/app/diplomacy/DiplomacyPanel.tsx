/**
 * 外交面板（P3-05）：势力列表、关系详情、9 类动作、条约与关系矩阵。
 * 动作只通过 dispatch('diplomacy.action') 写状态；按钮原因来自 can()。
 */
import { useMemo, useState } from 'react';
import type { Balance } from '../../data/schemas';
import {
  ACTION_LABELS,
  attitudeOf,
  diplomaticSeat,
  relationKey,
  relationOf
} from '../../core/diplomacy';
import { isAdjacentFactions } from '../../core/intel';
import type { DiploAction, DiploOffer, Faction, GameState, Treaty } from '../../core/types';
import EmptyState from '../common/EmptyState';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

type Filter = 'all' | 'adjacent' | 'war' | 'treaty';

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'adjacent', label: '接壤' },
  { id: 'war', label: '交战中' },
  { id: 'treaty', label: '有条约' }
];

const ATTITUDE_LABELS: Record<string, string> = {
  allied: '同盟',
  friendly: '友好',
  neutral: '中立',
  wary: '冷淡',
  hostile: '敌对'
};

const ACTION_ORDER: DiploAction[] = [
  'gift',
  'alliance',
  'truce',
  'marriage',
  'vassal',
  'persuade',
  'borrow',
  'intrigue',
  'declare_war'
];

const ACTION_HINTS: Record<DiploAction, string> = {
  gift: '立即提升关系，金额越高加成越高。',
  alliance: '关系足够时结盟；次月答复，交战中不可用。',
  truce: '结束战争；次月答复，关系过差会被拒绝。',
  marriage: '关系 ≥ 门槛时联姻；次月答复。',
  vassal: '要求对方称臣；次月答复，需对方较弱。',
  persuade: '劝降仅剩一城的势力；次月答复，兵力/声望需压倒。',
  borrow: '向非交战势力借兵；次月答复，目标需有足够驻军。',
  intrigue: '降低目标武将忠诚，需要情报 ≥2；立即生效并恶化关系。',
  declare_war: '立即宣战并撕毁所有条约，扣声望。'
};

const TREATY_LABELS: Record<Treaty['type'], string> = {
  alliance: '同盟',
  truce: '停战',
  marriage: '联姻',
  vassal: '称臣'
};

function cityCount(game: GameState, factionId: string): number {
  return Object.values(game.cities).filter((city) => city.factionId === factionId).length;
}

function isAtWar(game: GameState, a: string, b: string): boolean {
  return game.flags[`diplomacy.war.${relationKey(a, b)}`] !== undefined;
}

function relationClass(value: number): string {
  if (value <= -30) {
    return 'hostile';
  }
  if (value < 0) {
    return 'wary';
  }
  if (value >= 50) {
    return 'friendly';
  }
  return 'neutral';
}

function relationBar(value: number): string {
  return `${Math.round(((value + 100) / 200) * 100)}%`;
}

function acceptanceRange(
  action: DiploAction,
  relation: number,
  balance: Balance,
  target: Faction,
  actor: Faction
): '低' | '中' | '高' | null {
  const config = balance.diplomacy;
  let threshold: number;
  switch (action) {
    case 'alliance':
      threshold = config.allianceAcceptRelation;
      break;
    case 'truce':
      threshold = config.truceAcceptRelation;
      break;
    case 'marriage':
      threshold = config.marriageAcceptRelation;
      break;
    case 'vassal':
      threshold = config.vassalRelationMin;
      break;
    case 'persuade':
      threshold = config.persuadeRelationMin;
      break;
    case 'borrow':
      threshold = config.borrowRelationMin;
      break;
    default:
      return null;
  }
  if (action === 'vassal' && target.prestige > actor.prestige) {
    return '低';
  }
  const margin = relation - threshold;
  if (margin < 3) {
    return '低';
  }
  if (margin < 15) {
    return '中';
  }
  return '高';
}

function treatyText(treaty: Treaty): string {
  return `${TREATY_LABELS[treaty.type]} · 剩余 ${treaty.monthsLeft} 月`;
}

function pendingReplyFor(game: GameState, actorId: string, targetId: string): string | null {
  for (const event of game.pendingEvents) {
    if (event.eventId !== 'diplomacy.reply' || event.payload === undefined) {
      continue;
    }
    if (
      event.payload.actorFactionId === actorId &&
      event.payload.targetFactionId === targetId &&
      typeof event.payload.action === 'string'
    ) {
      return ACTION_LABELS[event.payload.action as DiploAction] ?? event.payload.action;
    }
  }
  return null;
}

export default function DiplomacyPanel() {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<DiploAction | null>(null);
  const [gold, setGold] = useState(0);
  const [officerId, setOfficerId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const playerId = game?.playerFactionId ?? '';
  const player = game?.factions[playerId];
  const playerSeatGold =
    game === null || game === undefined ? 0 : (diplomaticSeat(game, playerId)?.gold ?? 0);
  const allTargets = useMemo(() => {
    if (!game) {
      return [];
    }
    return Object.values(game.factions)
      .filter((faction) => faction.id !== playerId && cityCount(game, faction.id) > 0)
      .sort((a, b) => {
        const delta = relationOf(game, playerId, b.id) - relationOf(game, playerId, a.id);
        return delta !== 0 ? delta : a.id.localeCompare(b.id);
      });
  }, [game, playerId]);

  if (!game || !data || player === undefined) {
    return null;
  }

  const filteredTargets = allTargets.filter((faction) => {
    if (filter === 'adjacent') {
      return isAdjacentFactions(game, playerId, faction.id);
    }
    if (filter === 'war') {
      return isAtWar(game, playerId, faction.id);
    }
    if (filter === 'treaty') {
      return game.treaties.some(
        (treaty) =>
          (treaty.a === playerId && treaty.b === faction.id) ||
          (treaty.b === playerId && treaty.a === faction.id)
      );
    }
    return true;
  });
  const selected =
    filteredTargets.find((faction) => faction.id === selectedId) ?? filteredTargets[0];
  const relation = selected === undefined ? 0 : relationOf(game, playerId, selected.id);
  const attitude = selected === undefined ? 'neutral' : attitudeOf(game, playerId, selected.id);
  const selectedTreaties =
    selected === undefined
      ? []
      : game.treaties.filter(
          (treaty) =>
            (treaty.a === playerId && treaty.b === selected.id) ||
            (treaty.b === playerId && treaty.a === selected.id)
        );
  const borderCities =
    selected === undefined
      ? []
      : Object.values(game.cities).filter(
          (city) =>
            city.factionId === selected.id &&
            city.adjacent.some((id) => game.cities[id]?.factionId === playerId)
        );
  const targetOfficers =
    selected === undefined
      ? []
      : Object.values(game.officers)
          .filter(
            (officer) =>
              officer.alive &&
              officer.factionId === selected.id &&
              officer.cityId !== null &&
              officer.id !== selected.rulerId
          )
          .sort((a, b) => a.id.localeCompare(b.id));
  const currentAction = selectedAction;
  const offer: DiploOffer | undefined =
    currentAction === 'gift'
      ? { gold }
      : currentAction === 'intrigue' && officerId !== ''
        ? { officerId }
        : undefined;
  const command =
    selected === undefined || currentAction === null
      ? null
      : {
          type: 'diplomacy.action' as const,
          targetFactionId: selected.id,
          action: currentAction,
          offer
        };
  const availability =
    command === null
      ? { ok: false as const, code: 'E_INVALID_TARGET' as const, message: '请选择势力与动作' }
      : can(command);
  const range =
    currentAction === null || selected === undefined
      ? null
      : acceptanceRange(currentAction, relation, data.balance, selected, player);
  const pending = selected === undefined ? null : pendingReplyFor(game, playerId, selected.id);

  const selectFaction = (id: string): void => {
    setSelectedId(id);
    setSelectedAction(null);
    setConfirming(false);
    setNotice(null);
  };

  const selectAction = (action: DiploAction): void => {
    setSelectedAction(action);
    setConfirming(false);
    setNotice(null);
    setOfficerId(targetOfficers[0]?.id ?? '');
    if (action === 'gift') {
      setGold(data.balance.diplomacy.giftGold);
    }
  };

  const confirmDispatch = (): void => {
    if (command === null) {
      return;
    }
    const result = dispatch(command);
    if (!result.ok) {
      setNotice({ tone: 'error', text: `${result.code} · ${result.message}` });
      setConfirming(false);
      return;
    }
    const label = ACTION_LABELS[currentAction ?? 'gift'];
    setNotice({ tone: 'success', text: `已向${selected?.name ?? '目标'}派遣${label}使者` });
    setConfirming(false);
  };

  const actionLabel = (action: DiploAction): string => ACTION_LABELS[action];

  return (
    <section className="diplomacy-panel" aria-label="外交面板">
      <header className="diplomacy-head">
        <div>
          <p className="eyebrow">外交</p>
          <h2>合纵连横</h2>
          <p className="muted">
            左侧选择势力，右侧选择动作；派遣后立即执行或次月答复。成功率只给区间。
          </p>
        </div>
        <div className="diplomacy-head-actions">
          <button type="button" className="ghost" onClick={() => setMatrixOpen((open) => !open)}>
            {matrixOpen ? '收起关系矩阵' : '关系矩阵'}
          </button>
        </div>
      </header>

      {notice !== null && (
        <p
          className={notice.tone === 'error' ? 'error' : 'action-notice'}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      )}

      <div className="diplomacy-layout">
        <aside className="diplomacy-list-panel" aria-label="势力列表">
          <div className="diplomacy-filters" role="group" aria-label="势力筛选">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`chip-button${filter === item.id ? ' active' : ''}`}
                aria-pressed={filter === item.id}
                onClick={() => {
                  setFilter(item.id);
                  setSelectedAction(null);
                  setConfirming(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="diplomacy-faction-list" role="list" aria-label="势力列表">
            {filteredTargets.length === 0 ? (
              <p className="muted">没有符合筛选的势力。</p>
            ) : (
              filteredTargets.map((faction) => {
                const value = relationOf(game, playerId, faction.id);
                const factionAttitude = attitudeOf(game, playerId, faction.id);
                const ruler = game.officers[faction.rulerId];
                return (
                  <button
                    key={faction.id}
                    type="button"
                    className={`diplomacy-faction${selected?.id === faction.id ? ' selected' : ''}`}
                    aria-pressed={selected?.id === faction.id}
                    onClick={() => selectFaction(faction.id)}
                  >
                    <span
                      className="diplomacy-emblem"
                      style={{ background: faction.color }}
                      aria-hidden="true"
                    />
                    <span className="diplomacy-faction-main">
                      <strong>{faction.name}</strong>
                      <span>
                        {ruler?.name ?? faction.rulerId} · {cityCount(game, faction.id)} 城
                      </span>
                    </span>
                    <span className={`diplomacy-relation ${relationClass(value)}`}>{value}</span>
                    <span className={`diplomacy-attitude attitude-${factionAttitude}`}>
                      {ATTITUDE_LABELS[factionAttitude]}
                    </span>
                    <span className="diplomacy-bar">
                      <span
                        className={`diplomacy-bar-fill ${relationClass(value)}`}
                        style={{ width: relationBar(value) }}
                      />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {selected === undefined ? (
          <EmptyState title="没有可外交的势力" description="当前没有存活且可接触的势力。" />
        ) : (
          <>
            <section className="diplomacy-detail" aria-label="势力详情">
              <header className="diplomacy-detail-head">
                <div>
                  <p className="eyebrow">势力详情</p>
                  <h3>{selected.name}</h3>
                  <p className="muted">
                    君主 {game.officers[selected.rulerId]?.name ?? selected.rulerId} ·{' '}
                    {cityCount(game, selected.id)} 城 · 声望 {selected.prestige}
                  </p>
                </div>
                <div className="diplomacy-relation-big">
                  <strong className={relationClass(relation)}>{relation}</strong>
                  <span className={`diplomacy-attitude attitude-${attitude}`}>
                    {ATTITUDE_LABELS[attitude]}
                  </span>
                </div>
              </header>

              <dl className="facts">
                <div>
                  <dt>边境城</dt>
                  <dd>
                    {borderCities.length === 0
                      ? '不接壤'
                      : borderCities.map((c) => c.name).join('、')}
                  </dd>
                </div>
                <div>
                  <dt>关系</dt>
                  <dd>
                    <span className={`diplomacy-relation ${relationClass(relation)}`}>
                      {relation}
                    </span>{' '}
                    · {ATTITUDE_LABELS[attitude]}
                  </dd>
                </div>
                <div>
                  <dt>在途使者</dt>
                  <dd>{pending ?? '无'}</dd>
                </div>
              </dl>

              <h4>条约</h4>
              {selectedTreaties.length === 0 ? (
                <p className="muted">当前无条约。</p>
              ) : (
                <ul className="diplomacy-treaty-list">
                  {selectedTreaties.map((treaty) => (
                    <li key={treaty.id}>
                      <span>{treatyText(treaty)}</span>
                      <span className="muted">宣战会撕毁全部条约</span>
                    </li>
                  ))}
                </ul>
              )}

              {matrixOpen && <RelationMatrix game={game} playerId={playerId} />}
            </section>

            <section className="diplomacy-actions" aria-label="外交动作">
              <h3>可选动作</h3>
              <div className="diplomacy-action-list">
                {ACTION_ORDER.map((action) => {
                  const active = currentAction === action;
                  const actionCommand = {
                    type: 'diplomacy.action' as const,
                    targetFactionId: selected.id,
                    action,
                    offer:
                      action === 'gift'
                        ? { gold: data.balance.diplomacy.giftGold }
                        : action === 'intrigue' && targetOfficers[0] !== undefined
                          ? { officerId: targetOfficers[0].id }
                          : undefined
                  };
                  const actionAvailability = can(actionCommand);
                  return (
                    <button
                      key={action}
                      type="button"
                      className={`diplomacy-action${active ? ' selected' : ''}`}
                      aria-pressed={active}
                      onClick={() => selectAction(action)}
                    >
                      <span className="diplomacy-action-name">{actionLabel(action)}</span>
                      <span className="diplomacy-action-cost">
                        {action === 'gift'
                          ? `${formatNumber(data.balance.diplomacy.giftGold)} 金`
                          : action === 'borrow'
                            ? `${formatNumber(data.balance.diplomacy.borrowGold)} 金`
                            : action === 'intrigue'
                              ? `${formatNumber(data.balance.diplomacy.intrigueGold)} 金`
                              : action === 'declare_war'
                                ? `声望 -${data.balance.diplomacy.declareWarPrestigeLoss}+`
                                : '无金'}
                      </span>
                      <span className="diplomacy-action-hint">{ACTION_HINTS[action]}</span>
                      {actionAvailability.ok === false && (
                        <span className="diplomacy-action-blocked">
                          {actionAvailability.message}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {currentAction !== null && (
                <div className="diplomacy-action-detail">
                  <h4>{ACTION_LABELS[currentAction]}</h4>
                  <p className="muted">{ACTION_HINTS[currentAction]}</p>

                  {currentAction === 'gift' && (
                    <div className="slider-field">
                      <label htmlFor="diplomacy-gift">礼金</label>
                      <input
                        id="diplomacy-gift"
                        type="range"
                        min={data.balance.diplomacy.giftGold}
                        max={Math.max(
                          data.balance.diplomacy.giftGold,
                          Math.min(data.balance.diplomacy.giftGold * 4, playerSeatGold)
                        )}
                        step={100}
                        value={gold}
                        onChange={(event) => {
                          setGold(Number(event.target.value));
                          setConfirming(false);
                        }}
                      />
                      <strong>{formatNumber(gold)} 金</strong>
                    </div>
                  )}

                  {currentAction === 'intrigue' && (
                    <div className="field">
                      <label className="field-label" htmlFor="diplomacy-officer">
                        目标武将
                      </label>
                      <select
                        id="diplomacy-officer"
                        value={officerId}
                        onChange={(event) => {
                          setOfficerId(event.target.value);
                          setConfirming(false);
                        }}
                      >
                        {targetOfficers.length === 0 ? (
                          <option value="">无可用目标</option>
                        ) : (
                          targetOfficers.map((officer) => (
                            <option key={officer.id} value={officer.id}>
                              {officer.name} · 忠诚 {officer.loyalty}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  <dl className="facts diplomacy-action-facts">
                    <div>
                      <dt>关系</dt>
                      <dd>{relation}</dd>
                    </div>
                    <div>
                      <dt>预计答复</dt>
                      <dd>
                        {range === null
                          ? currentAction === 'declare_war'
                            ? '立即开战'
                            : currentAction === 'gift'
                              ? '立即生效'
                              : '立即生效'
                          : `${range}（低/中/高）`}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    className="primary"
                    disabled={!availability.ok}
                    title={availability.ok ? undefined : availability.message}
                    onClick={() => setConfirming(true)}
                  >
                    派遣使者
                  </button>
                  {!availability.ok && (
                    <p className="policy-blocked" role="status">
                      {availability.message}
                    </p>
                  )}

                  {confirming && (
                    <div
                      className={`policy-confirm${currentAction === 'declare_war' ? ' danger' : ''}`}
                      role={currentAction === 'declare_war' ? 'alertdialog' : 'dialog'}
                      aria-label="确认外交派遣"
                    >
                      <p>
                        向「{selected.name}」派遣「{ACTION_LABELS[currentAction]}」使者？
                        {range === null ? '' : ` 成功率区间：${range}。`}
                      </p>
                      <div className="policy-confirm-actions">
                        <button
                          type="button"
                          className={currentAction === 'declare_war' ? 'danger' : 'primary'}
                          onClick={confirmDispatch}
                        >
                          确认派遣
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setConfirming(false)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </section>
  );
}

function RelationMatrix({ game, playerId }: { game: GameState; playerId: string }) {
  const factions = useMemo(
    () => Object.values(game.factions).sort((a, b) => a.id.localeCompare(b.id)),
    [game.factions]
  );
  // 关系矩阵是 6×6 派生数据：一次算好每格数值，避免渲染期重复调用 relationOf。
  const rows = useMemo(
    () =>
      factions.map((row) => ({
        row,
        values: factions.map((column) =>
          row.id === column.id ? null : relationOf(game, row.id, column.id)
        )
      })),
    [factions, game]
  );
  return (
    <div className="diplomacy-matrix" role="grid" aria-label="关系矩阵">
      <div className="diplomacy-matrix-row diplomacy-matrix-head" role="row">
        <span role="columnheader">势力</span>
        {factions.map((faction) => (
          <span role="columnheader" key={faction.id}>
            {faction.name}
          </span>
        ))}
      </div>
      {rows.map(({ row, values }) => (
        <div
          className={`diplomacy-matrix-row${row.id === playerId ? ' player-row' : ''}`}
          role="row"
          key={row.id}
        >
          <span role="rowheader">{row.name}</span>
          {factions.map((column, index) => {
            const value = values[index];
            return (
              <span
                role="gridcell"
                key={column.id}
                className={`diplomacy-matrix-cell ${value === null ? 'self' : relationClass(value)}`}
                title={`${row.name} ↔ ${column.name}：${value === null ? 0 : value}`}
              >
                {value === null ? '—' : value}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
