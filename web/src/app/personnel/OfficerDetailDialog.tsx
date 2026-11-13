/**
 * 武将详情（P1-08）：立绘/占位、生平、年龄、五维、兵种适性、特技与忠诚拆解。
 * 生平为构建期静态文案，不进存档；年龄只从 core 的 ageOf 派生，避免第二套口径。
 * 忠诚拆解只展示已接入分项，其余标注“P2 接入”，不提前实现 P2 结算规则。
 */
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Balance } from '../../data/schemas';
import type { GameState, Officer } from '../../core/types';
import { explainLoyalty } from '../../core/personnel';
import { ageOf } from '../../core/succession';
import StatBar from '../common/StatBar';
import OfficerPortrait from './OfficerPortrait';
import { getOfficerBio } from './officerBios';

const STAT_ORDER: ReadonlyArray<{ key: keyof Officer['stats']; label: string }> = [
  { key: 'lead', label: '统率' },
  { key: 'might', label: '武力' },
  { key: 'intel', label: '智力' },
  { key: 'politics', label: '政治' },
  { key: 'charm', label: '魅力' }
];

const APT_ORDER: ReadonlyArray<{ key: keyof Officer['troopApt']; label: string }> = [
  { key: 'cavalry', label: '骑兵' },
  { key: 'infantry', label: '步兵' },
  { key: 'archer', label: '弓兵' },
  { key: 'navy', label: '水军' }
];

function formatFactor(value: number): string {
  if (value === 0) {
    return '0.0';
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

interface OfficerDetailDialogProps {
  officer: Officer;
  state: GameState;
  balance: Balance;
  onClose: () => void;
}

export default function OfficerDetailDialog({
  officer,
  state,
  balance,
  onClose
}: OfficerDetailDialogProps) {
  const [showLoyalty, setShowLoyalty] = useState(false);
  const faction = officer.factionId === null ? undefined : state.factions[officer.factionId];
  const city = officer.cityId === null ? undefined : state.cities[officer.cityId];
  // 君主没有实际忠诚机制：详情不显示忠诚数值与拆解，避免误导。
  const isRuler = faction?.rulerId === officer.id;
  const breakdown = explainLoyalty(state, officer.id, balance);
  const age = ageOf(officer, state.date);
  const bio = getOfficerBio(officer.id);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="officer-dialog-overlay" />
        <Dialog.Content className="officer-dialog">
          <header className="officer-dialog-head">
            <OfficerPortrait
              officerId={officer.id}
              name={officer.name}
              factionColor={faction?.color}
              size="lg"
            />
            <div className="officer-dialog-identity">
              <Dialog.Title className="officer-dialog-title">{officer.name}</Dialog.Title>
              <Dialog.Description className="muted">
                {`${faction?.name ?? '在野'} · ${city?.name ?? '未任城'} · ${age} 岁 · `}
                {isRuler ? '君主' : `忠诚 ${officer.loyalty}`}
              </Dialog.Description>
              <ul className="trait-list" aria-label="特技">
                {officer.traits.length > 0 ? (
                  officer.traits.map((trait) => <li key={trait}>{trait}</li>)
                ) : (
                  <li className="muted">无特技</li>
                )}
              </ul>
            </div>
            <button type="button" className="ghost" onClick={onClose}>
              关闭详情
            </button>
          </header>

          <div className="officer-dialog-body">
            {bio !== undefined && (
              <section className="officer-dialog-section" aria-label="生平">
                <h3>生平</h3>
                <p className="officer-bio">{bio}</p>
              </section>
            )}

            <section className="officer-dialog-section" aria-label="五维">
              <h3>五维</h3>
              <div className="stat-bars">
                {STAT_ORDER.map((stat) => (
                  <StatBar key={stat.key} label={stat.label} value={officer.stats[stat.key]} />
                ))}
              </div>
            </section>

            <section className="officer-dialog-section" aria-label="兵种适性">
              <h3>兵种适性</h3>
              <dl className="apt-grid">
                {APT_ORDER.map((apt) => (
                  <div key={apt.key}>
                    <dt>{apt.label}</dt>
                    <dd className={`apt-grade apt-grade-${officer.troopApt[apt.key]}`}>
                      {officer.troopApt[apt.key]}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            {!isRuler && (
              <section className="officer-dialog-section" aria-label="忠诚拆解">
                <div className="loyalty-head">
                  <h3>忠诚拆解</h3>
                  <button
                    type="button"
                    className="ghost"
                    aria-expanded={showLoyalty}
                    onClick={() => setShowLoyalty((shown) => !shown)}
                  >
                    为何
                  </button>
                </div>
                {showLoyalty && breakdown !== null && (
                  <>
                    <dl className="loyalty-list">
                      {breakdown.factors.map((factor) => (
                        <div key={factor.key}>
                          <dt>{factor.label}</dt>
                          <dd>
                            {factor.value === null ? (
                              <span className="loyalty-pending">P2 接入</span>
                            ) : (
                              formatFactor(factor.value)
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="muted">
                      已接入分项合计 {formatFactor(breakdown.availableTotal)} ·{' '}
                      {breakdown.pendingCount} 项待 P2 接入；仅供参考，暂不参与月度结算。
                    </p>
                  </>
                )}
              </section>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
