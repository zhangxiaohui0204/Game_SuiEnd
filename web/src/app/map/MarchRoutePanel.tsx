/**
 * 出征路线预览（P3-03）：目标模式下显示行程、粮耗、补给线与守备，确认后才发兵。
 * 纯展示组件；可用性来自 can()，按钮禁用原因与命令执行保持一致。
 * P5-03/F2：确认出征改为两步——先看兵力/粮草/跳数/守军估值，再点“确认发兵”。
 */
import { useEffect, useState } from 'react';
import type { Availability } from '../../core/commands';
import type { MarchPreview } from '../../core/military';
import { formatNumber } from '../format';

interface MarchRoutePanelProps {
  preview: MarchPreview;
  routeNames: string[];
  leaderName: string;
  availability: Availability;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function MarchRoutePanel({
  preview,
  routeNames,
  leaderName,
  availability,
  onConfirm,
  onCancel
}: MarchRoutePanelProps) {
  const [confirming, setConfirming] = useState(false);
  const battle = preview.battle;

  // 换目标或换军团时退回第一步，避免把上一次的确认状态带到新目标。
  useEffect(() => {
    setConfirming(false);
  }, [preview.armyId, preview.targetCityId]);

  return (
    <section className="march-preview" role="region" aria-label="出征路线预览">
      <header className="march-preview-head">
        <div>
          <p className="panel-label">
            {leaderName}军 → {preview.targetName}
          </p>
          <h3>{preview.friendly ? '开赴友城' : '出征敌城'}</h3>
        </div>
        <button
          type="button"
          className="ghost march-preview-close"
          aria-label="取消目标选择"
          onClick={onCancel}
        >
          取消
        </button>
      </header>

      <dl className="facts">
        <div>
          <dt>路线</dt>
          <dd>{routeNames.join(' → ')}</dd>
        </div>
        <div>
          <dt>行程</dt>
          <dd>{preview.etaMonths} 月</dd>
        </div>
        <div>
          <dt>预计粮耗</dt>
          <dd>
            {formatNumber(preview.foodCost)}（月耗 {formatNumber(preview.monthlyFood)}）
          </dd>
        </div>
        <div>
          <dt>随军粮</dt>
          <dd>可支撑 {preview.foodMonths} 月</dd>
        </div>
        <div>
          <dt>补给线</dt>
          <dd>{preview.supplyOpen ? '沿途友城通畅' : '补给线中断'}</dd>
        </div>
        <div>
          <dt>守军 / 城防</dt>
          <dd>
            {formatNumber(preview.defenderGarrison)} / {preview.defenderDefense}
          </dd>
        </div>
        {preview.defenderSiege > 0 && (
          <div>
            <dt>围城等级</dt>
            <dd>{preview.defenderSiege}</dd>
          </div>
        )}
        {battle !== null && (
          <div>
            <dt>战力预估</dt>
            <dd>
              我 {formatNumber(battle.attackerMin)}–{formatNumber(battle.attackerMax)} / 守{' '}
              {formatNumber(battle.defenderPower)}
            </dd>
          </div>
        )}
      </dl>

      <div className="march-preview-actions">
        {confirming ? (
          <div className="march-confirm" role="group" aria-label="出征二次确认">
            <p className="march-confirm-title">
              确认{preview.friendly ? '开赴' : '出征'}
              {preview.targetName}？
            </p>
            <ul className="march-confirm-facts">
              <li>兵力 {formatNumber(preview.troops)}</li>
              <li>随军粮 {formatNumber(preview.armyFood)}</li>
              <li>
                跳数 {preview.etaMonths} 月 · 预计粮耗 {formatNumber(preview.foodCost)}
              </li>
              <li>
                目标守军估值 {formatNumber(preview.defenderGarrison)} · 城防{' '}
                {preview.defenderDefense}
                {battle !== null && ` · 城破概率 ${Math.round(battle.captureChance * 100)}%`}
              </li>
            </ul>
            <div className="march-confirm-buttons">
              <button
                type="button"
                className="primary"
                disabled={!availability.ok}
                title={availability.ok ? '确认后立即发兵' : availability.message}
                onClick={onConfirm}
              >
                确认发兵
              </button>
              <button type="button" className="ghost" onClick={() => setConfirming(false)}>
                再想想
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={!availability.ok}
            title={
              availability.ok
                ? '先查看兵力、粮草、跳数与守军估值，再次确认后才发兵'
                : availability.message
            }
            onClick={() => setConfirming(true)}
          >
            确认出征
          </button>
        )}
        {!availability.ok && <p className="error">{availability.message}</p>}
      </div>
    </section>
  );
}
