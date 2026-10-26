/**
 * 战前军令弹窗（P3-04）：阵法、战法、单挑、战败围城。
 * 规则校验与执行共用 can()/dispatch；未解锁战法、低武力单挑会显示原因。
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { availableTactics } from '../../core/military';
import { useGameStore } from '../store/gameStore';

interface ArmyOrdersDialogProps {
  armyId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}

export default function ArmyOrdersDialog({
  armyId,
  open,
  onOpenChange,
  onSaved
}: ArmyOrdersDialogProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [formation, setFormation] = useState('fish_scale');
  const [tactics, setTactics] = useState<string[]>([]);
  const [duel, setDuel] = useState(false);
  const [siegeOnFailure, setSiegeOnFailure] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const army = game !== null && armyId !== null ? game.armies[armyId] : undefined;

  useEffect(() => {
    if (!open || army === undefined) {
      return;
    }
    setFormation(army.formation ?? 'fish_scale');
    setTactics([...(army.tactics ?? [])]);
    setDuel(army.duel === true);
    setSiegeOnFailure(army.siegeOnFailure === true);
    setNotice(null);
  }, [open, army]);

  if (!game || !data || army === undefined) {
    return null;
  }

  const leader = game.officers[army.leaderId];
  const available = availableTactics(game, army, data.balance);
  const duelEligible = (leader?.stats.might ?? 0) >= data.balance.combat.duelMinMight;
  const effectiveDuel = duelEligible ? duel : false;
  const command = {
    type: 'army.orders' as const,
    armyId: army.id,
    formation,
    tactics,
    duel: effectiveDuel,
    siegeOnFailure
  };
  const availability = can(command);

  const toggleTactic = (tacticId: string): void => {
    setNotice(null);
    setTactics((current) => {
      if (current.includes(tacticId)) {
        return current.filter((id) => id !== tacticId);
      }
      if (current.length >= data.balance.combat.maxTactics) {
        setNotice(`战法最多 ${data.balance.combat.maxTactics} 个`);
        return current;
      }
      return [...current, tacticId];
    });
  };

  const handleConfirm = (): void => {
    if (!availability.ok) {
      return;
    }
    const result = dispatch(command);
    if (!result.ok) {
      setNotice(`${result.code} · ${result.message}`);
      return;
    }
    onSaved(`${leader?.name ?? army.leaderId}军令已更新`);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="military-modal-overlay" />
        <Dialog.Content className="military-modal orders-modal" aria-label="战前军令">
          <header className="military-modal-head">
            <div>
              <Dialog.Title className="military-modal-title">战前军令</Dialog.Title>
              <Dialog.Description className="muted">
                主将 {leader?.name ?? army.leaderId} · 武力 {leader?.stats.might ?? 0}； 单挑需武力
                ≥ {data.balance.combat.duelMinMight}。
              </Dialog.Description>
            </div>
            <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
              关闭
            </button>
          </header>

          <section className="orders-section" aria-label="阵法">
            <h3>阵法</h3>
            <div className="chips">
              {Object.entries(data.balance.combat.formations).map(([id, config]) => (
                <button
                  key={id}
                  type="button"
                  className={`chip-button${formation === id ? ' active' : ''}`}
                  aria-pressed={formation === id}
                  onClick={() => {
                    setFormation(id);
                    setNotice(null);
                  }}
                >
                  {config.name} · 攻 {config.attack.toFixed(2)} / 守 {config.defense.toFixed(2)}
                </button>
              ))}
            </div>
          </section>

          <section className="orders-section" aria-label="战法">
            <h3>战法（最多 {data.balance.combat.maxTactics} 个）</h3>
            {available.length === 0 ? (
              <p className="muted">当前主副将没有已解锁战法。</p>
            ) : (
              <div className="chips">
                {available.map((id) => {
                  const config = data.balance.combat.tactics[id];
                  const selected = tactics.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`chip-button${selected ? ' active' : ''}`}
                      aria-pressed={selected}
                      onClick={() => toggleTactic(id)}
                    >
                      {config?.name ?? id} · 攻 {config?.attack.toFixed(2)} / 守{' '}
                      {config?.defense.toFixed(2)}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="orders-section orders-toggles" aria-label="战斗选项">
            <label className={`check-row${duelEligible ? '' : ' disabled'}`}>
              <input
                type="checkbox"
                checked={effectiveDuel}
                disabled={!duelEligible}
                onChange={(event) => setDuel(event.target.checked)}
              />
              <span>
                发起单挑
                {!duelEligible && (
                  <small>武力不足 {data.balance.combat.duelMinMight}，不会触发</small>
                )}
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={siegeOnFailure}
                onChange={(event) => setSiegeOnFailure(event.target.checked)}
              />
              <span>
                不胜则围城
                <small>仅出征战斗生效；粮尽或士气过低会撤退</small>
              </span>
            </label>
          </section>

          <div className="orders-summary">
            <span className="chip">
              当前阵型：{data.balance.combat.formations[formation]?.name ?? formation}
            </span>
            <span className="chip">战法 {tactics.length}</span>
            <span className="chip">单挑 {effectiveDuel ? '开' : '关'}</span>
            <span className="chip">围城 {siegeOnFailure ? '开' : '关'}</span>
          </div>

          <div className="army-submit">
            <button
              type="button"
              className="primary"
              disabled={!availability.ok}
              title={availability.ok ? undefined : availability.message}
              onClick={handleConfirm}
            >
              确认军令
            </button>
            {!availability.ok && (
              <p className="error" role="status">
                {availability.message}
              </p>
            )}
            {notice !== null && (
              <p className="error" role="status">
                {notice}
              </p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
