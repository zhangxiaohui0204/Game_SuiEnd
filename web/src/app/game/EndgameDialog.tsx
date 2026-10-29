/**
 * 终局结算画面（P4-13）：统一天下 / 势力覆亡。
 * 终局是 `cities` 的派生事实，弹窗不提供关闭与继续游戏，只能返回主菜单。
 */
import * as Dialog from '@radix-ui/react-dialog';
import type { Outcome } from '../../core/outcome';
import { formatNumber } from '../format';

interface EndgameDialogProps {
  outcome: Outcome;
  onLeave: () => void;
}

const TITLES: Record<Outcome['kind'], string> = {
  victory: '天下归一',
  defeat: '势力覆亡'
};

/** 月数转「X 年 Y 月」；不足一年只显示月。 */
export function durationLabel(months: number): string {
  const years = Math.floor((months - 1) / 12);
  const rest = ((months - 1) % 12) + 1;
  return years > 0 ? `${years} 年 ${rest} 月` : `${rest} 月`;
}

export default function EndgameDialog({ outcome, onLeave }: EndgameDialogProps) {
  const subtitle =
    outcome.kind === 'victory'
      ? `${outcome.factionName}已并天下，群雄尽归。`
      : `${outcome.factionName}城池尽失，社稷不存。`;

  return (
    <Dialog.Root open onOpenChange={() => undefined}>
      <Dialog.Portal>
        <Dialog.Overlay className="endgame-overlay" />
        <Dialog.Content
          className={`endgame-dialog endgame-${outcome.kind}`}
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          <p className="endgame-kicker">大业十三年 · 天下大势</p>
          <Dialog.Title className="endgame-title">{TITLES[outcome.kind]}</Dialog.Title>
          <Dialog.Description className="endgame-subtitle">{subtitle}</Dialog.Description>

          <dl className="endgame-stats">
            <div>
              <dt>共历</dt>
              <dd>{durationLabel(outcome.monthsPlayed)}</dd>
            </div>
            <div>
              <dt>终局</dt>
              <dd>
                {outcome.date.year} 年 {outcome.date.month} 月
              </dd>
            </div>
            <div>
              <dt>城池</dt>
              <dd>{formatNumber(outcome.cityCount)}</dd>
            </div>
            <div>
              <dt>武将</dt>
              <dd>{formatNumber(outcome.officerCount)}</dd>
            </div>
            <div>
              <dt>存活势力</dt>
              <dd>{outcome.aliveFactionCount}</dd>
            </div>
          </dl>

          <footer className="endgame-footer">
            <button type="button" className="primary" onClick={onLeave}>
              返回主菜单
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
