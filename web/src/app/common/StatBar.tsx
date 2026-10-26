/** 属性条（P1-06/P1-08）：城池与武将面板共用，统一 0–100 的展示口径。 */
interface StatBarProps {
  label: string;
  value: number;
  max?: number;
}

export default function StatBar({ label, value, max = 100 }: StatBarProps) {
  const width = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  return (
    <div
      className="stat-bar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div className="stat-bar-head">
        <span>{label}</span>
        <span>{value}</span>
      </div>
      <div className="stat-bar-track">
        <span style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
