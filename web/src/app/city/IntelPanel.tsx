/**
 * 城池「情报」页（P2-11 UI 落地 + P5-03 反馈补强）。
 *
 * 上半「派斥候」：把已有的 intel.recon 命令接出来。可用性走 store.can()，
 * 写入只走 store.dispatch()；禁用原因直接显示在按钮下方，避免"灰按钮没原因"。
 * 下半「接壤敌情」：纯派生自 core/borderIntel，情报等级 < 2 时只给倍数与风险，
 * 不会把真实兵力当"情报"透给玩家。
 */
import { useEffect, useMemo, useState } from 'react';
import { deriveBorderThreats, type BorderRisk, type BorderThreat } from '../../core/borderIntel';
import { planIntelRecon } from '../../core/intel';
import type { City, Command } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

const RISK_LABELS: Record<BorderRisk, string> = {
  high: '风险高',
  medium: '风险中',
  low: '风险低',
  unknown: '情报不足'
};

const INTEL_LABELS = ['未侦察', '概略', '详细', '详尽'];

/** 只取 intel.recon 这一支：spread 时不会退化回 Command 联合的其它成员。 */
type IntelCommand = Extract<Command, { type: 'intel.recon' }>;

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
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [targetCityId, setTargetCityId] = useState('');
  const [officerId, setOfficerId] = useState('');
  const [gold, setGold] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // 切城后清掉上一座城的侦察结果，避免把「夏 升至 2 级」带到别的城池页。
  useEffect(() => {
    setNotice(null);
  }, [city.id]);

  const threats = useMemo(() => (game === null ? [] : deriveBorderThreats(game)), [game]);
  const rows = threats.filter((threat) => threat.cityId === city.id);

  const officers = useMemo(() => {
    if (game === null) {
      return [];
    }
    return Object.values(game.officers)
      .filter(
        (officer) =>
          officer.alive && officer.factionId === game.playerFactionId && officer.cityId === city.id
      )
      .sort((a, b) => b.stats.intel - a.stats.intel || a.id.localeCompare(b.id));
  }, [game, city.id]);

  const goldOptions = useMemo(() => {
    const config = data?.balance.intel;
    if (config === undefined) {
      return [];
    }
    const min = config.reconGoldMin;
    const max = config.reconGoldMax;
    return [...new Set([min, Math.round((min + max) / 2), max])];
  }, [data]);

  // 未手动选择时回落到第一个可选目标/武将/费用，避免额外的同步 state。
  const target = rows.find((row) => row.enemyCityId === targetCityId) ?? rows[0];
  const officer = officers.find((entry) => entry.id === officerId) ?? officers[0];
  const goldValue = goldOptions.includes(gold) ? gold : (goldOptions[0] ?? 0);

  const reconCommand: IntelCommand | null =
    target === undefined || officer === undefined
      ? null
      : {
          type: 'intel.recon',
          targetFactionId: target.enemyFactionId,
          targetCityId: target.enemyCityId,
          mode: 'recon',
          officerId: officer.id,
          gold: goldValue
        };
  const infiltrateCommand: IntelCommand | null =
    reconCommand === null ? null : { ...reconCommand, mode: 'infiltrate' };

  const recon = reconCommand === null ? null : can(reconCommand);
  const infiltrate = infiltrateCommand === null ? null : can(infiltrateCommand);

  // 已到 2 级再侦察不会提级，只会白扣金；规则层不拦，UI 必须拦住并说明原因。
  const reconBlocked = target !== undefined && target.intelLevel >= 2;
  const reconDisabled = recon?.ok !== true || reconBlocked;
  const reconReason =
    reconBlocked && target !== undefined
      ? `${target.enemyFactionName} 已是详细情报`
      : recon !== null && !recon.ok
        ? recon.message
        : '';

  const infiltrateChance =
    game !== null && data !== null && infiltrateCommand !== null
      ? (() => {
          const plan = planIntelRecon(game, game.playerFactionId, infiltrateCommand, data.balance);
          return plan.ok ? plan.chance : null;
        })()
      : null;

  const submit = (command: IntelCommand | null): void => {
    if (command === null) {
      return;
    }
    const result = dispatch(command);
    if (!result.ok) {
      setNotice(`${result.code} · ${result.message}`);
      return;
    }
    const gained = result.events.find((event) => event.type === 'intel.gained');
    const exposed = result.events.some((event) => event.type === 'intel.exposed');
    if (exposed) {
      setNotice(`潜入暴露：${officer?.name ?? ''} 声望受损`);
    } else if (gained !== undefined) {
      setNotice(`情报更新：${target?.enemyFactionName ?? ''} 升至 ${gained.level} 级`);
    } else {
      setNotice('已派出斥候');
    }
  };

  if (rows.length === 0) {
    return <p className="muted">周边没有接壤的敌对城池。</p>;
  }

  const highCount = rows.filter((row) => row.risk === 'high').length;
  const coarse = rows.some((row) => row.intelLevel < 2);

  return (
    <div className="intel-panel">
      <section className="intel-recon" aria-label="派斥候">
        <h3>派斥候</h3>
        <div className="intel-recon-fields">
          <div className="field">
            <label className="field-label" htmlFor="intel-target-select">
              目标
            </label>
            <select
              id="intel-target-select"
              value={target?.enemyCityId ?? ''}
              onChange={(event) => setTargetCityId(event.target.value)}
            >
              {rows.map((row) => (
                <option key={row.enemyCityId} value={row.enemyCityId}>
                  {row.enemyFactionName}·{row.enemyCityName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="intel-officer-select">
              执行人
            </label>
            <select
              id="intel-officer-select"
              value={officer?.id ?? ''}
              onChange={(event) => setOfficerId(event.target.value)}
              disabled={officers.length === 0}
            >
              {officers.length === 0 && <option value="">本城无可用武将</option>}
              {officers.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}（智 {entry.stats.intel}）
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="intel-gold-select">
              费用
            </label>
            <select
              id="intel-gold-select"
              value={goldValue}
              onChange={(event) => setGold(Number(event.target.value))}
            >
              {goldOptions.map((option) => (
                <option key={option} value={option}>
                  金 {option}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="intel-recon-actions">
          <button
            type="button"
            className="primary"
            disabled={reconDisabled}
            onClick={() => submit(reconCommand)}
          >
            侦察（升至详细）
          </button>
          <button
            type="button"
            className="ghost"
            disabled={infiltrate?.ok !== true}
            onClick={() => submit(infiltrateCommand)}
          >
            潜入{infiltrateChance === null ? '' : `（${Math.round(infiltrateChance * 100)}%）`}
          </button>
        </div>

        {reconDisabled && <p className="muted">侦察不可用：{reconReason}</p>}
        {infiltrate !== null && !infiltrate.ok && (
          <p className="muted">潜入不可用：{infiltrate.message}</p>
        )}
        {notice !== null && (
          <p className="intel-notice" role="status">
            {notice}
          </p>
        )}
      </section>

      <p className="muted">
        周边接壤敌城 {rows.length} 处，其中风险高 {highCount} 处。
        {coarse && ' 情报仅概略时按倍数估算，派斥候可升级为详细。'}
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
