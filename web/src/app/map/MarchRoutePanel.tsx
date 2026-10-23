/**
 * 出征路线预览（P3-03）：目标模式下显示行程、粮耗、补给线与守备，确认后才发兵。
 * 纯展示组件；可用性来自 can()，按钮禁用原因与命令执行保持一致。
 */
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
  const battle = preview.battle;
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
        <button
          type="button"
          className="primary"
          disabled={!availability.ok}
          title={availability.ok ? undefined : availability.message}
          onClick={onConfirm}
        >
          确认出征
        </button>
        {!availability.ok && <p className="error">{availability.message}</p>}
      </div>
    </section>
  );
}
