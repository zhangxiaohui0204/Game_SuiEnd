/**
 * 内政页（P1-06）：9 张指令卡 + 执行人 + 预览 + 确认弹窗。
 * 可用性统一走 store.can()，预览走 core.planDevelop，确认后只通过 store.dispatch 写入。
 * 预览与结算是同一套公式，因此文案使用“执行结果预览”而不是估值区间。
 */
import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { CityActionConfig } from '../../data/schemas';
import { CITY_STAT_LABELS, hasActedThisMonth, planDevelop } from '../../core/city';
import type { Availability } from '../../core/commands';
import type { City, DevelopAction } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

const ACTION_ORDER: readonly DevelopAction[] = [
  'reclaim',
  'commerce',
  'fortify',
  'recruit',
  'drill',
  'relief',
  'patrol',
  'school',
  'farm'
];

function costLabel(config: CityActionConfig): string {
  const parts: string[] = [];
  if (config.goldCost > 0) {
    parts.push(`金 ${config.goldCost}`);
  }
  if (config.foodCost > 0) {
    parts.push(`粮 ${config.foodCost}`);
  }
  const minGarrison = config.minGarrison ?? 0;
  if (minGarrison > 0) {
    parts.push(`需驻军 ${minGarrison}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '无消耗';
}

function effectLabel(config: CityActionConfig): string {
  const parts: string[] = [];
  if (config.stat !== null) {
    parts.push(`${CITY_STAT_LABELS[config.stat]} +${config.baseMin}~${config.baseMax}`);
  }
  if ((config.recruitShare ?? 0) > 0) {
    parts.push('兵力 +');
  }
  if ((config.foodYieldRatio ?? 0) > 0) {
    parts.push('粮 +');
  }
  const moraleMin = config.moraleMin ?? 0;
  const moraleMax = config.moraleMax ?? 0;
  if (moraleMin !== 0 || moraleMax !== 0) {
    const sign = moraleMax > 0 ? '+' : '';
    parts.push(`民心 ${sign}${moraleMin}~${moraleMax}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

interface Notice {
  text: string;
  ok: boolean;
}

interface DomesticPanelProps {
  city: City;
  readOnly: boolean;
}

export default function DomesticPanel({ city, readOnly }: DomesticPanelProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const officers = useMemo(() => {
    if (!game) {
      return [];
    }
    return Object.values(game.officers)
      .filter(
        (officer) =>
          officer.alive && officer.factionId === game.playerFactionId && officer.cityId === city.id
      )
      .sort((a, b) => b.stats.politics - a.stats.politics);
  }, [game, city.id]);

  // 默认执行人为太守；太守不在本城或不可用时退回“无官员”（最低效率）。
  const [officerId, setOfficerId] = useState<string>(() => {
    const governorId = city.governorId;
    return governorId !== null && officers.some((officer) => officer.id === governorId)
      ? governorId
      : '';
  });
  const [selectedAction, setSelectedAction] = useState<DevelopAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // 跨月后旧的选择与提示都会失效，避免把上个月的“已执行”带到新回合。
  useEffect(() => {
    setSelectedAction(null);
    setNotice(null);
  }, [game?.date.year, game?.date.month]);

  const availability = useMemo(() => {
    const result = {} as Record<DevelopAction, Availability>;
    for (const action of ACTION_ORDER) {
      result[action] = can({
        type: 'city.develop',
        cityId: city.id,
        action,
        officerId: officerId === '' ? undefined : officerId
      });
    }
    return result;
  }, [can, city.id, officerId, game]);

  const plan = useMemo(() => {
    if (!game || !data || selectedAction === null) {
      return null;
    }
    return planDevelop(
      game,
      game.playerFactionId,
      {
        cityId: city.id,
        action: selectedAction,
        officerId: officerId === '' ? undefined : officerId
      },
      data.balance
    );
  }, [game, data, city.id, selectedAction, officerId]);

  if (!game || !data) {
    return null;
  }

  const acted = hasActedThisMonth(game, city.id);
  const selectedAvailability = selectedAction === null ? null : availability[selectedAction];
  const selectedLabel =
    selectedAction === null ? '' : data.balance.cityAction.actions[selectedAction].name;
  const officerName =
    officerId === ''
      ? '无（最低效率）'
      : (officers.find((officer) => officer.id === officerId)?.name ?? '无（最低效率）');
  const preview = plan?.ok ? plan.preview : null;

  const handleConfirm = (): void => {
    if (selectedAction === null) {
      return;
    }
    const result = dispatch({
      type: 'city.develop',
      cityId: city.id,
      action: selectedAction,
      officerId: officerId === '' ? undefined : officerId
    });
    setConfirmOpen(false);
    if (result.ok) {
      setNotice({ text: `已执行：${selectedLabel}`, ok: true });
      setSelectedAction(null);
    } else {
      setNotice({ text: result.message, ok: false });
    }
  };

  return (
    <div className="domestic-panel">
      {readOnly && <p className="action-banner">只读：非我方城池，无法执行内政指令。</p>}
      {!readOnly && acted && <p className="action-banner">本月已执行指令，下月解锁。</p>}

      <div className="action-grid" role="group" aria-label="内政指令">
        {ACTION_ORDER.map((action) => {
          const config = data.balance.cityAction.actions[action];
          const reason = availability[action];
          return (
            <button
              key={action}
              type="button"
              className={`action-card${selectedAction === action ? ' selected' : ''}`}
              aria-label={config.name}
              aria-pressed={selectedAction === action}
              disabled={!reason.ok}
              title={reason.ok ? undefined : `${reason.code} · ${reason.message}`}
              onClick={() => setSelectedAction(action)}
            >
              <span className="action-card-title">{config.name}</span>
              <span className="action-card-cost">{costLabel(config)}</span>
              <span className="action-card-effect">{effectLabel(config)}</span>
            </button>
          );
        })}
      </div>

      <div className="action-side">
        <div className="field">
          <label className="field-label" htmlFor="city-officer-select">
            执行人
          </label>
          <select
            id="city-officer-select"
            value={officerId}
            onChange={(event) => setOfficerId(event.target.value)}
            disabled={readOnly}
          >
            <option value="">无（最低效率）</option>
            {officers.map((officer) => (
              <option key={officer.id} value={officer.id}>
                {officer.name} · 政治 {officer.stats.politics}
              </option>
            ))}
          </select>
        </div>

        <section className="action-preview" aria-label="效果预览">
          <h3>执行结果预览</h3>
          {selectedAction === null && <p className="muted">选择左侧指令查看消耗与执行结果。</p>}
          {selectedAction !== null && plan !== null && !plan.ok && (
            <p className="error">{plan.message}</p>
          )}
          {preview !== null && (
            <dl className="facts">
              <div>
                <dt>指令 / 执行人</dt>
                <dd>
                  {preview.label} / {officerName}
                </dd>
              </div>
              <div>
                <dt>消耗</dt>
                <dd>
                  金 {formatNumber(preview.goldCost)} · 粮 {formatNumber(preview.foodCost)}
                </dd>
              </div>
              <div>
                <dt>效率 / 规模</dt>
                <dd>
                  {preview.efficiency.toFixed(2)} × {preview.cityScale.toFixed(2)}
                </dd>
              </div>
              {preview.stat !== null && (
                <div>
                  <dt>效果</dt>
                  <dd>
                    {CITY_STAT_LABELS[preview.stat]} {preview.statBefore ?? 0} →{' '}
                    {preview.statAfter ?? 0}（{preview.delta >= 0 ? '+' : ''}
                    {preview.delta}）{preview.statCap !== null ? ` · 上限 ${preview.statCap}` : ''}
                  </dd>
                </div>
              )}
              {preview.garrisonDelta > 0 && (
                <>
                  <div>
                    <dt>驻军</dt>
                    <dd>+{formatNumber(preview.garrisonDelta)}</dd>
                  </div>
                  <div>
                    <dt>兵役池</dt>
                    <dd>
                      {formatNumber(preview.manpowerBefore)} → {formatNumber(preview.manpowerAfter)}
                    </dd>
                  </div>
                  {preview.horseCost > 0 && (
                    <div>
                      <dt>马匹</dt>
                      <dd>-{formatNumber(preview.horseCost)}</dd>
                    </div>
                  )}
                </>
              )}
              {preview.moraleDelta !== 0 && (
                <div>
                  <dt>民心</dt>
                  <dd>
                    {preview.moraleDelta > 0 ? '+' : ''}
                    {preview.moraleDelta}
                  </dd>
                </div>
              )}
              {preview.foodGain > 0 && (
                <div>
                  <dt>粮草</dt>
                  <dd>+{formatNumber(preview.foodGain)}</dd>
                </div>
              )}
            </dl>
          )}
        </section>

        <button
          type="button"
          className="primary"
          disabled={
            selectedAction === null || selectedAvailability === null || !selectedAvailability.ok
          }
          title={
            selectedAvailability !== null && !selectedAvailability.ok
              ? `${selectedAvailability.code} · ${selectedAvailability.message}`
              : undefined
          }
          onClick={() => setConfirmOpen(true)}
        >
          执行指令
        </button>

        {notice !== null && (
          <p className={notice.ok ? 'action-notice' : 'error'} role="status">
            {notice.text}
          </p>
        )}
      </div>

      <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="city-confirm-overlay" />
          <Dialog.Content className="city-confirm">
            <Dialog.Title className="city-confirm-title">确认执行「{selectedLabel}」</Dialog.Title>
            <Dialog.Description className="muted">
              {city.name} · 执行人 {officerName} · 确认后本月不可再执行其他指令。
            </Dialog.Description>
            <div className="city-confirm-actions">
              <button type="button" className="ghost" onClick={() => setConfirmOpen(false)}>
                取消
              </button>
              <button type="button" className="primary" onClick={handleConfirm}>
                确认执行
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
