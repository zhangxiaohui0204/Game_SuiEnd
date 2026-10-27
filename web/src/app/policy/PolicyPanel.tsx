/**
 * 政策面板（P3-01）：3 槽位、14 项政策、分类卡、详情、颁布/替换/废止。
 * 所有写操作都走 gameStore.dispatch → commands.execute；按钮禁用原因来自 can()。
 */
import { useMemo, useState } from 'react';
import type { Balance } from '../../data/schemas';
import { aggregatePolicyModifiers } from '../../core/modifiers';
import Button from '../common/Button';
import { policyArrearsKey, policyCooldownKey } from '../../core/policy';
import type { PolicyState } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

type Category = 'economy' | 'military' | 'governance' | 'culture';

const CATEGORY_LABELS: Record<Category, string> = {
  economy: '经济',
  military: '军事',
  governance: '治理',
  culture: '文教'
};

const CATEGORY_ORDER: Category[] = ['economy', 'military', 'governance', 'culture'];

const POLICY_CATEGORY: Record<string, Category> = {
  juntian: 'economy',
  tax_cut: 'economy',
  trade: 'economy',
  tuntian: 'economy',
  salt_monopoly: 'economy',
  fubing: 'military',
  mercenary: 'military',
  fortify: 'military',
  scout: 'military',
  meritocracy: 'governance',
  aristocracy: 'governance',
  harsh_law: 'governance',
  benevolent: 'governance',
  school: 'culture'
};

const EFFECT_LABELS: Record<string, string> = {
  goldIncome: '金收',
  foodIncome: '粮产',
  morale: '民心',
  loyalty: '忠诚',
  recruitChance: '招募',
  defense: '城防',
  attack: '攻击',
  moveSpeed: '行军',
  supplyCost: '补给消耗',
  buildSpeed: '建设',
  populationGrowth: '人口增长',
  order: '治安'
};

const PERCENT_KEYS = new Set([
  'goldIncome',
  'foodIncome',
  'recruitChance',
  'defense',
  'attack',
  'moveSpeed',
  'supplyCost',
  'buildSpeed',
  'populationGrowth'
]);

interface PendingAction {
  kind: 'enact' | 'repeal';
  policyId: string;
  slot?: number;
  replace?: boolean;
}

function monthIndex(date: { year: number; month: number }): number {
  return date.year * 12 + date.month - 1;
}

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${value}`;
}

function effectText(key: string, value: number): string {
  if (PERCENT_KEYS.has(key)) {
    return `${signed(Math.round(value * 100))}%`;
  }
  return signed(Math.round(value));
}

function cooldownLeft(
  game: ReturnType<typeof useGameStore.getState>['game'],
  factionId: string,
  policyId: string
): number {
  if (game === null) {
    return 0;
  }
  const until = game.flags[policyCooldownKey(factionId, policyId)];
  if (typeof until !== 'number') {
    return 0;
  }
  return Math.max(0, until - monthIndex(game.date));
}

function progressLabel(policy: PolicyState, config: Balance['policy']['policies'][string]): string {
  if (policy.active) {
    return '已生效';
  }
  if (policy.progress >= 100) {
    return '已生效';
  }
  return `研议 ${policy.progress}% · 每月 +${config.progressPerMonth}`;
}

export default function PolicyPanel() {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const dispatch = useGameStore((state) => state.dispatch);
  const can = useGameStore((state) => state.can);

  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const factionId = game?.playerFactionId ?? '';
  const policies = useMemo(
    () => (game ? game.policies.filter((policy) => policy.factionId === factionId) : []),
    [game, factionId]
  );
  const modifiers = useMemo(
    () => (game && data ? aggregatePolicyModifiers(game, factionId, data.balance) : null),
    [game, data, factionId]
  );
  // 政策卡列表按分类分组 + 排序；configs 随 data 稳定，避免每次渲染重排 14 张卡。
  const configsForGrouping = data?.balance.policy.policies;
  const grouped = useMemo(
    () =>
      configsForGrouping === undefined
        ? []
        : CATEGORY_ORDER.map((category) => ({
            category,
            items: Object.entries(configsForGrouping)
              .filter(([id]) => (POLICY_CATEGORY[id] ?? 'governance') === category)
              .sort(([a], [b]) => a.localeCompare(b))
          })),
    [configsForGrouping]
  );

  if (!game || !data) {
    return null;
  }

  const configs = data.balance.policy.policies;
  const slotCount = data.balance.policy.slots;
  const slots = Array.from({ length: slotCount }, (_, index) => index);
  const selectedConfig = selectedPolicyId === null ? undefined : configs[selectedPolicyId];
  const selectedExisting = policies.find((policy) => policy.id === selectedPolicyId);
  const slotPolicy = policies.find((policy) => policy.slot === selectedSlot);
  const activePolicies = policies.filter((policy) => policy.active);

  const actionCommand =
    selectedPolicyId === null
      ? null
      : {
          type: 'policy.enact' as const,
          policyId: selectedPolicyId,
          slot: selectedSlot,
          replace: slotPolicy !== undefined
        };
  const actionAvailability = actionCommand === null ? null : can(actionCommand);
  const canReplace =
    selectedConfig !== undefined &&
    selectedExisting === undefined &&
    !(slotPolicy !== undefined && slotPolicy.id === selectedPolicyId);
  const actionEnabled = canReplace && actionAvailability?.ok === true;
  const blockedMessage =
    actionAvailability?.ok === false ? actionAvailability.message : '当前不可颁布';

  const requestEnact = (): void => {
    if (selectedPolicyId === null || !actionEnabled) {
      return;
    }
    setPending({
      kind: 'enact',
      policyId: selectedPolicyId,
      slot: selectedSlot,
      replace: slotPolicy !== undefined
    });
  };

  const requestRepeal = (policy: PolicyState): void => {
    setSelectedPolicyId(policy.id);
    setSelectedSlot(policy.slot);
    setPending({ kind: 'repeal', policyId: policy.id });
  };

  const confirmPending = (): void => {
    if (pending === null) {
      return;
    }
    const result =
      pending.kind === 'enact'
        ? dispatch({
            type: 'policy.enact',
            policyId: pending.policyId,
            slot: pending.slot ?? 0,
            replace: pending.replace === true
          })
        : dispatch({ type: 'policy.repeal', policyId: pending.policyId });
    if (!result.ok) {
      setNotice({ tone: 'error', text: `${result.code} · ${result.message}` });
      setPending(null);
      return;
    }
    const name = configs[pending.policyId]?.name ?? pending.policyId;
    setNotice({
      tone: 'success',
      text: pending.kind === 'enact' ? `${name}已颁布` : `${name}已废止`
    });
    setPending(null);
  };

  return (
    <section className="policy-panel" aria-label="政策面板">
      <header className="policy-head">
        <div>
          <p className="eyebrow">朝政</p>
          <h2>政策与法令</h2>
          <p className="muted">
            3 个槽位同时推进；冲突、冷却与欠费会阻止或暂停政策。颁布需先选政策、再选槽位。
          </p>
        </div>
        <div className="policy-head-meta">
          <span className="chip">已生效 {activePolicies.length}</span>
          <span className="chip">研议中 {policies.length - activePolicies.length}</span>
        </div>
      </header>

      <div className="policy-slots" aria-label="政策槽位">
        {slots.map((slot) => {
          const policy = policies.find((item) => item.slot === slot);
          const config = policy === undefined ? undefined : configs[policy.id];
          const arrears =
            policy !== undefined &&
            game.flags[policyArrearsKey(factionId, policy.id)] !== undefined;
          const selected = selectedSlot === slot;
          return (
            <div
              key={slot}
              className={`policy-slot${selected ? ' selected' : ''}${policy === undefined ? ' empty' : ''}`}
            >
              <button
                type="button"
                className="policy-slot-select"
                aria-label={`政策槽位 ${slot + 1}${policy === undefined ? '：空' : `：${config?.name ?? policy.id}`}`}
                aria-pressed={selected}
                onClick={() => {
                  setSelectedSlot(slot);
                  setPending(null);
                }}
              >
                <span className="policy-slot-index">槽位 {slot + 1}</span>
                {policy === undefined || config === undefined ? (
                  <span className="policy-slot-empty">空槽位，选择政策后颁布</span>
                ) : (
                  <>
                    <strong>{config.name}</strong>
                    <span className="policy-slot-status">
                      {arrears ? '欠费 · 进度暂停' : progressLabel(policy, config)}
                    </span>
                    <span className="policy-slot-upkeep">
                      维护 {formatNumber(config.upkeep)} 金/月
                    </span>
                    <progress max={100} value={policy.progress} />
                  </>
                )}
              </button>
              {policy !== undefined && (
                <button
                  type="button"
                  className="ghost policy-slot-repeal"
                  onClick={() => requestRepeal(policy)}
                >
                  废止
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="policy-layout">
        <div className="policy-catalog">
          {grouped.map((group) => (
            <section
              key={group.category}
              className="policy-group"
              aria-label={CATEGORY_LABELS[group.category]}
            >
              <h3>{CATEGORY_LABELS[group.category]}</h3>
              <div className="policy-grid">
                {group.items.map(([id, config]) => {
                  const enacted = policies.find((policy) => policy.id === id);
                  const selected = selectedPolicyId === id;
                  const cooldown = cooldownLeft(game, factionId, id);
                  const conflicts = config.conflicts.filter((conflictId) =>
                    policies.some((policy) => policy.id === conflictId)
                  );
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`policy-card${selected ? ' selected' : ''}${enacted ? ' enacted' : ''}`}
                      aria-pressed={selected}
                      aria-label={`政策：${config.name}`}
                      onClick={() => {
                        setSelectedPolicyId(id);
                        if (enacted !== undefined) {
                          setSelectedSlot(enacted.slot);
                        }
                        setPending(null);
                        setNotice(null);
                      }}
                    >
                      <span className="policy-card-head">
                        <strong>{config.name}</strong>
                        <span className="policy-card-cost">{formatNumber(config.goldCost)} 金</span>
                      </span>
                      <span className="policy-card-desc">{config.description}</span>
                      <span className="policy-card-tags">
                        {enacted !== undefined && (
                          <span className="policy-tag active">槽位 {enacted.slot + 1}</span>
                        )}
                        {enacted?.active === true && (
                          <span className="policy-tag active">生效</span>
                        )}
                        {conflicts.length > 0 && (
                          <span className="policy-tag danger">冲突 {conflicts.length}</span>
                        )}
                        {cooldown > 0 && (
                          <span className="policy-tag warn">冷却 {cooldown} 月</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <aside className="policy-detail" aria-label="政策详情">
          {selectedConfig === undefined ? (
            <p className="muted">选择左侧政策卡查看费用、效果、冲突与槽位操作。</p>
          ) : (
            <>
              <div className="policy-detail-head">
                <div>
                  <p className="eyebrow">
                    {CATEGORY_LABELS[POLICY_CATEGORY[selectedPolicyId ?? ''] ?? 'governance']}
                  </p>
                  <h3>{selectedConfig.name}</h3>
                </div>
                <span className="chip">
                  {selectedExisting === undefined ? '未颁布' : `槽位 ${selectedExisting.slot + 1}`}
                </span>
              </div>
              <p>{selectedConfig.description}</p>
              <dl className="policy-stats">
                <div>
                  <dt>颁布费用</dt>
                  <dd>{formatNumber(selectedConfig.goldCost)} 金</dd>
                </div>
                <div>
                  <dt>维护</dt>
                  <dd>{formatNumber(selectedConfig.upkeep)} 金/月</dd>
                </div>
                <div>
                  <dt>进度</dt>
                  <dd>+{selectedConfig.progressPerMonth}/月</dd>
                </div>
                <div>
                  <dt>冷却</dt>
                  <dd>{selectedConfig.cooldownMonths} 月</dd>
                </div>
              </dl>

              <h4>效果</h4>
              <ul className="policy-effects">
                {Object.entries(selectedConfig.effects).map(([key, value]) => (
                  <li key={key}>
                    <span>{EFFECT_LABELS[key] ?? key}</span>
                    <strong className={value >= 0 ? 'positive' : 'negative'}>
                      {effectText(key, value)}
                    </strong>
                  </li>
                ))}
              </ul>

              {selectedConfig.conflicts.length > 0 && (
                <>
                  <h4>冲突</h4>
                  <p className="muted">
                    {selectedConfig.conflicts.map((id) => configs[id]?.name ?? id).join('、')}
                  </p>
                </>
              )}

              <div className="policy-slot-picker" role="group" aria-label="选择政策槽位">
                {slots.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    className={selectedSlot === slot ? 'chip-button active' : 'chip-button'}
                    aria-pressed={selectedSlot === slot}
                    onClick={() => {
                      setSelectedSlot(slot);
                      setPending(null);
                    }}
                  >
                    槽位 {slot + 1}
                  </button>
                ))}
              </div>

              {selectedExisting !== undefined ? (
                <div className="policy-detail-actions">
                  <p className="muted">该政策已在槽位 {selectedExisting.slot + 1}。</p>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => requestRepeal(selectedExisting)}
                  >
                    废止
                  </button>
                </div>
              ) : (
                <div className="policy-detail-actions">
                  <Button
                    variant="primary"
                    disabled={!actionEnabled}
                    reason={blockedMessage}
                    title={
                      actionEnabled
                        ? slotPolicy === undefined
                          ? '颁布到空槽位'
                          : `替换槽位 ${selectedSlot + 1} 的${configs[slotPolicy.id]?.name ?? slotPolicy.id}`
                        : blockedMessage
                    }
                    onClick={requestEnact}
                  >
                    {slotPolicy === undefined ? '颁布' : '替换'}
                  </Button>
                  {actionAvailability?.ok === false && (
                    <p className="policy-blocked" role="status">
                      {actionAvailability.message}
                    </p>
                  )}
                </div>
              )}

              {pending !== null && (
                <div className="policy-confirm" role="alertdialog" aria-label="确认政策操作">
                  <p>
                    {pending.kind === 'enact'
                      ? `确认${pending.replace ? '替换' : '颁布'}「${configs[pending.policyId]?.name ?? pending.policyId}」到槽位 ${(pending.slot ?? 0) + 1}？`
                      : `确认废止「${configs[pending.policyId]?.name ?? pending.policyId}」？`}
                  </p>
                  <div className="policy-confirm-actions">
                    <button type="button" className="primary" onClick={confirmPending}>
                      确认
                    </button>
                    <button type="button" className="ghost" onClick={() => setPending(null)}>
                      取消
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </aside>
      </div>

      <section className="policy-modifiers" aria-label="当前政策修正">
        <h3>当前生效修正</h3>
        {modifiers === null || activePolicies.length === 0 ? (
          <p className="muted">暂无生效政策。</p>
        ) : (
          <ul>
            {Object.entries(modifiers)
              .filter(([, value]) => value !== 0)
              .map(([key, value]) => (
                <li key={key}>
                  <span>{EFFECT_LABELS[key] ?? key}</span>
                  <strong className={value >= 0 ? 'positive' : 'negative'}>
                    {effectText(key, value)}
                  </strong>
                </li>
              ))}
          </ul>
        )}
      </section>

      {notice !== null && (
        <div
          className={`policy-notice ${notice.tone}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}
    </section>
  );
}
