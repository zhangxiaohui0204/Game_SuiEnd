/**
 * 城池「情报」页（P2-11 情报等级的 UI 落地 + P5-03 反馈补强）。
 * 只读派生：邻敌兵力与风险全部来自 core/borderIntel，不写 GameState、不消耗随机数。
 * 情报等级 < 2 时只给倍数与风险研判，不暴露精确兵力。
 */
import { useMemo } from 'react';
import { deriveBorderThreats, type BorderRisk, type BorderThreat } from '../../core/borderIntel';
import type { City } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

const RISK_LABELS: Record<BorderRisk, string> = {
  high: '风险高',
  medium: '风险中',
  low: '风险低',
  unknown: '情报不足'
};

const INTEL_LABELS = ['未侦察', '概略', '详细', '详尽'];

/** 0 级情报只给「情报不足」：倍数也是由真实兵力算出的，不能拿来兜底。 */
function strengthLabel(threat: BorderThreat): string {
  if (threat.intelLevel <= 0) {
    return '情报不足';
  }
  if (threat.ownTroops <= 0) {
    return '我方无守军';
  }
  if (threat.enemyTroops !== null) {
    return formatNumber(threat.enemyTroops);
  }
  return `约 ${threat.ratio ?? '不明'} 倍`;
}

export default function IntelPanel({ city }: { city: City }) {
  const game = useGameStore((state) => state.game);
  const threats = useMemo(() => (game === null ? [] : deriveBorderThreats(game)), [game]);
  const rows = threats.filter((threat) => threat.cityId === city.id);

  if (rows.length === 0) {
    return <p className="muted">周边没有接壤的敌对城池。</p>;
  }

  const highCount = rows.filter((row) => row.risk === 'high').length;
  const coarse = rows.some((row) => row.intelLevel < 2);

  return (
    <div className="intel-panel">
      <p className="muted">
        周边接壤敌城 {rows.length} 处，其中风险高 {highCount} 处。
        {coarse && ' 当前情报仅为概略，兵力按倍数估算。'}
      </p>
      <ul className="intel-list">
        {rows.map((row) => (
          <li key={row.enemyCityId} className="intel-row">
            <div className="intel-row-head">
              <strong>{row.enemyCityName}</strong>
              <span className="intel-faction">{row.enemyFactionName}</span>
              <span className={`intel-risk-chip intel-risk-${row.risk}`}>
                {RISK_LABELS[row.risk]}
              </span>
            </div>
            <div className="intel-row-body">
              <span>敌军 {strengthLabel(row)}</span>
              <span>我方守备 {formatNumber(row.ownTroops)}</span>
              <span className="muted">情报{INTEL_LABELS[row.intelLevel] ?? '未知'}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
