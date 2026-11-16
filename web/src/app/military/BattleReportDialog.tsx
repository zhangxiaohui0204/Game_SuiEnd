/**
 * 战报弹窗（P1-09 / P3-04）：阵法、战法、单挑、伤亡、俘获、围城与城池归属。
 * 战报不写存档，关闭即丢弃；俘虏本体仍在 GameState，可从军务面板继续处理。
 * 折叠：己方参战的战报直接展开；其余势力之间的战事收进「天下战事」，
 * 默认收起，避免多军团混战时 AI 对 AI 的战报占满弹窗。
 */
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { BattleReport } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

interface BattleReportDialogProps {
  reports: BattleReport[];
  onClose: () => void;
  onOpenCaptives?: () => void;
}

interface ReportNaming {
  formationName: (id: string) => string;
  tacticName: (id: string) => string;
  officerName: (id: string) => string;
}

function BattleReportCard({
  report,
  formationName,
  tacticName,
  officerName,
  onOpenCaptives
}: { report: BattleReport } & ReportNaming & { onOpenCaptives?: () => void }) {
  const capturedNames = report.capturedOfficerIds.map(officerName);

  return (
    <article className="battle-report">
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

      <div className="battle-report-tags">
        <span className="chip">阵法 {formationName(report.formation)}</span>
        <span className="chip">
          战法 {report.tactics.length === 0 ? '无' : report.tactics.map(tacticName).join('、')}
        </span>
        <span className="chip">
          单挑{' '}
          {report.duel === null
            ? '未触发'
            : `${report.duel.winner === 'attacker' ? '攻方胜' : '守方胜'} ${report.duel.attackerScore} / ${report.duel.defenderScore}`}
        </span>
        <span className="chip">围城 {report.siegeLevel} 级</span>
        <span className="chip">
          士气 {report.attackerMorale} / {report.defenderMorale}
        </span>
        {report.captureChance !== undefined && (
          <span className="chip">
            城破 {Math.round(report.captureChance * 100)}%
            {report.captureRoll !== undefined ? `（抽签 ${report.captureRoll.toFixed(2)}）` : ''}
          </span>
        )}
        {report.attackerQuality !== undefined && (
          <span className="chip">
            质量 新{report.attackerQuality.rookie} / 劲{report.attackerQuality.veteran} / 猛
            {report.attackerQuality.elite}
          </span>
        )}
      </div>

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

      <div className="battle-captures">
        <strong>俘获：</strong>
        {capturedNames.length === 0 ? (
          <span className="muted">无</span>
        ) : (
          <span>{capturedNames.join('、')}</span>
        )}
        {capturedNames.length > 0 && onOpenCaptives !== undefined && (
          <button type="button" className="ghost" onClick={onOpenCaptives}>
            处理战俘
          </button>
        )}
      </div>

      {report.stages !== undefined && report.stages.length > 0 && (
        <div className="battle-stages">
          <strong>三阶段消耗</strong>
          {report.stages.map((stage) => (
            <span key={stage.round} className="chip">
              第 {stage.round} 回合：攻损 {stage.attackerLosses} / 守损 {stage.defenderLosses} ·
              士气 {stage.attackerMorale}/{stage.defenderMorale}
            </span>
          ))}
        </div>
      )}

      <ul className="battle-lines">
        {report.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </article>
  );
}

export default function BattleReportDialog({
  reports,
  onClose,
  onOpenCaptives
}: BattleReportDialogProps) {
  const data = useGameStore((state) => state.data);
  const game = useGameStore((state) => state.game);
  const [worldOpen, setWorldOpen] = useState(false);

  const naming: ReportNaming = {
    formationName: (id) => data?.balance.combat.formations[id]?.name ?? id,
    tacticName: (id) => data?.balance.combat.tactics[id]?.name ?? id,
    officerName: (id) => game?.officers[id]?.name ?? id
  };

  const playerFactionId = game?.playerFactionId ?? null;
  const involvesPlayer = (report: BattleReport): boolean =>
    playerFactionId !== null &&
    (report.attackerFactionId === playerFactionId || report.defenderFactionId === playerFactionId);

  const ownReports = reports.filter(involvesPlayer);
  const worldReports = reports.filter((report) => !involvesPlayer(report));

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="battle-dialog-overlay" />
        <Dialog.Content className="battle-dialog">
          <header className="battle-dialog-head">
            <div>
              <Dialog.Title className="battle-dialog-title">战报</Dialog.Title>
              <Dialog.Description className="muted">
                本月共 {reports.length} 场战斗（我方 {ownReports.length}{' '}
                场）；战报只在本次结算有效。
              </Dialog.Description>
            </div>
            <button type="button" className="ghost" onClick={onClose}>
              关闭战报
            </button>
          </header>

          {ownReports.length > 0 ? (
            <section className="battle-report-list" aria-label="我方战报">
              {ownReports.map((report) => (
                <BattleReportCard
                  key={report.id}
                  report={report}
                  {...naming}
                  onOpenCaptives={onOpenCaptives}
                />
              ))}
            </section>
          ) : (
            <p className="muted battle-report-empty">本月没有己方参战的战斗。</p>
          )}

          {worldReports.length > 0 && (
            <div className="battle-report-fold">
              <button
                type="button"
                className="battle-report-fold-toggle"
                aria-expanded={worldOpen}
                onClick={() => setWorldOpen((open) => !open)}
              >
                天下战事 · {worldReports.length} 场{worldOpen ? '（收起）' : '（展开）'}
              </button>
              {worldOpen && (
                <div className="battle-report-list">
                  {worldReports.map((report) => (
                    <BattleReportCard
                      key={report.id}
                      report={report}
                      {...naming}
                      onOpenCaptives={onOpenCaptives}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
