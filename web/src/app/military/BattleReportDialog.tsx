/**
 * 战报弹窗（P1-09）：展示月底结算产生的瞬时战报。
 * 战报不写存档，关闭即丢弃；P2 再加入逐回合回放与俘虏操作。
 */
import * as Dialog from '@radix-ui/react-dialog';
import type { BattleReport } from '../../core/types';
import { formatNumber } from '../format';

interface BattleReportDialogProps {
  reports: BattleReport[];
  onClose: () => void;
}

export default function BattleReportDialog({ reports, onClose }: BattleReportDialogProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="battle-dialog-overlay" />
        <Dialog.Content className="battle-dialog">
          <header className="battle-dialog-head">
            <div>
              <Dialog.Title className="battle-dialog-title">战报</Dialog.Title>
              <Dialog.Description className="muted">
                本月共 {reports.length} 场战斗；战报只在本次结算有效。
              </Dialog.Description>
            </div>
            <button type="button" className="ghost" onClick={onClose}>
              关闭战报
            </button>
          </header>

          <div className="battle-report-list">
            {reports.map((report) => (
              <article className="battle-report" key={report.id}>
                <header className="battle-report-head">
                  <h3>
                    {report.attackerFactionName} · {report.attackerLeaderName} → {report.cityName}
                  </h3>
                  <span
                    className={`battle-result battle-result-${report.winner}`}
                    aria-label={report.cityCaptured ? '攻城成功' : '进攻失败'}
                  >
                    {report.cityCaptured ? '攻城成功' : '进攻失败'}
                  </span>
                </header>

                <dl className="facts battle-facts">
                  <div>
                    <dt>攻方兵力 / 伤亡</dt>
                    <dd>
                      {formatNumber(report.attackerTroops)} / {formatNumber(report.attackerLosses)}
                    </dd>
                  </div>
                  <div>
                    <dt>守方兵力 / 伤亡</dt>
                    <dd>
                      {formatNumber(report.defenderTroops)} / {formatNumber(report.defenderLosses)}
                    </dd>
                  </div>
                  <div>
                    <dt>攻方战力</dt>
                    <dd>{formatNumber(report.attackerPower)}</dd>
                  </div>
                  <div>
                    <dt>守方战力</dt>
                    <dd>{formatNumber(report.defenderPower)}</dd>
                  </div>
                  <div>
                    <dt>攻方残军</dt>
                    <dd>{formatNumber(report.attackerSurvivors)}</dd>
                  </div>
                  <div>
                    <dt>守方残军</dt>
                    <dd>{formatNumber(report.defenderSurvivors)}</dd>
                  </div>
                </dl>

                <ul className="battle-lines">
                  {report.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
