/**
 * 俘虏处理（P3-04/P3-06 共用）：招降 / 收押 / 释放 / 处决。
 * 招降选择付款城与礼金；释放/处决二次确认，处决使用危险色。
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { planPersuade } from '../../core/personnelCommands';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';

interface CaptiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type PendingAction = { kind: 'release' | 'execute'; officerId: string };

export default function CaptiveDialog({ open, onOpenChange }: CaptiveDialogProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paymentCityId, setPaymentCityId] = useState('');
  const [gold, setGold] = useState(0);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const captives = useMemo(
    () =>
      game === null
        ? []
        : game.personnel.captives.filter(
            (captive) => captive.holderFactionId === game.playerFactionId
          ),
    [game]
  );
  const paymentCities = useMemo(
    () =>
      game === null
        ? []
        : Object.values(game.cities)
            .filter((city) => city.factionId === game.playerFactionId)
            .sort((a, b) => b.gold - a.gold || a.id.localeCompare(b.id)),
    [game]
  );
  const captivesRef = useRef(captives);
  const paymentCitiesRef = useRef(paymentCities);
  captivesRef.current = captives;
  paymentCitiesRef.current = paymentCities;

  // 只在打开时重置；俘虏操作后保留 notice，避免成功后立即被清空。
  useEffect(() => {
    if (!open) {
      return;
    }
    setSelectedId(captivesRef.current[0]?.officerId ?? null);
    setPaymentCityId(paymentCitiesRef.current[0]?.id ?? '');
    setGold(data?.balance.personnel.persuade.minGold ?? 100);
    setPending(null);
    setNotice(null);
  }, [open, data]);

  if (!game || !data) {
    return null;
  }

  const selected = captives.find((captive) => captive.officerId === selectedId) ?? captives[0];
  const officer = selected === undefined ? undefined : game.officers[selected.officerId];
  const paymentCity = paymentCities.find((city) => city.id === paymentCityId) ?? paymentCities[0];
  const minGold = data.balance.personnel.persuade.minGold;
  const maxGold = data.balance.personnel.persuade.maxGold;
  const affordableMax = paymentCity === undefined ? 0 : Math.min(maxGold, paymentCity.gold);
  const effectiveGold = Math.min(maxGold, Math.max(minGold, gold));
  const persuadeCommand =
    selected === undefined || paymentCity === undefined
      ? null
      : {
          type: 'personnel.persuade' as const,
          officerId: selected.officerId,
          cityId: paymentCity.id,
          gold: effectiveGold
        };
  const persuadeAvailability =
    persuadeCommand === null
      ? {
          ok: false as const,
          code: 'E_INVALID_TARGET' as const,
          message: '没有可用俘虏或付款城'
        }
      : can(persuadeCommand);
  const chance =
    selected !== undefined && paymentCity !== undefined
      ? planPersuade(
          game,
          game.playerFactionId,
          {
            officerId: selected.officerId,
            cityId: paymentCity.id,
            gold: effectiveGold
          },
          data.balance
        )
      : null;

  const closePending = (): void => {
    setPending(null);
  };

  const handlePersuade = (): void => {
    if (persuadeCommand === null) {
      return;
    }
    const result = dispatch(persuadeCommand);
    if (!result.ok) {
      setNotice({ tone: 'error', text: `${result.code} · ${result.message}` });
      return;
    }
    const stillCaptive = result.state.personnel.captives.some(
      (captive) => captive.officerId === selected?.officerId
    );
    setNotice({
      tone: 'success',
      text: stillCaptive ? `${officer?.name ?? '目标'}拒绝招降` : `${officer?.name ?? '目标'}归降`
    });
    setPending(null);
  };

  const confirmPending = (): void => {
    if (pending === null) {
      return;
    }
    const result = dispatch(
      pending.kind === 'release'
        ? { type: 'personnel.release', officerId: pending.officerId }
        : { type: 'personnel.execute', officerId: pending.officerId }
    );
    if (!result.ok) {
      setNotice({ tone: 'error', text: `${result.code} · ${result.message}` });
      setPending(null);
      return;
    }
    const name = game.officers[pending.officerId]?.name ?? pending.officerId;
    setNotice({
      tone: 'success',
      text: pending.kind === 'release' ? `${name}已释放` : `${name}已处决`
    });
    setPending(null);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="military-modal-overlay" />
        <Dialog.Content className="military-modal captive-modal" aria-label="俘虏">
          <header className="military-modal-head">
            <div>
              <Dialog.Title className="military-modal-title">俘虏</Dialog.Title>
              <Dialog.Description className="muted">
                共 {captives.length} 名俘虏；招降消耗礼金，释放/处决需二次确认。
              </Dialog.Description>
            </div>
            <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
              关闭
            </button>
          </header>

          {captives.length === 0 ? (
            <p className="muted">当前没有俘虏。</p>
          ) : (
            <div className="captive-layout">
              <div className="captive-list" role="list" aria-label="俘虏列表">
                {captives.map((captive) => {
                  const item = game.officers[captive.officerId];
                  const active = selected?.officerId === captive.officerId;
                  return (
                    <button
                      key={captive.officerId}
                      type="button"
                      className={`captive-item${active ? ' selected' : ''}`}
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedId(captive.officerId);
                        setPending(null);
                        setNotice(null);
                      }}
                    >
                      <strong>{item?.name ?? captive.officerId}</strong>
                      <span>
                        {game.factions[captive.originalFactionId ?? '']?.name ?? '不明'} ·{' '}
                        {game.cities[captive.cityId]?.name ?? captive.cityId}
                      </span>
                    </button>
                  );
                })}
              </div>

              <section className="captive-detail" aria-label="俘虏详情">
                <h3>{officer?.name ?? '目标'}</h3>
                <dl className="facts">
                  <div>
                    <dt>原势力</dt>
                    <dd>{game.factions[selected?.originalFactionId ?? '']?.name ?? '不明'}</dd>
                  </div>
                  <div>
                    <dt>统率 / 武力</dt>
                    <dd>
                      {officer?.stats.lead ?? 0} / {officer?.stats.might ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt>智力 / 政治</dt>
                    <dd>
                      {officer?.stats.intel ?? 0} / {officer?.stats.politics ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt>忠诚</dt>
                    <dd>{officer?.loyalty ?? 0}</dd>
                  </div>
                </dl>

                <div className="field">
                  <label className="field-label" htmlFor="captive-pay-city">
                    招降付款城
                  </label>
                  <select
                    id="captive-pay-city"
                    value={paymentCity?.id ?? ''}
                    onChange={(event) => {
                      setPaymentCityId(event.target.value);
                      setGold(minGold);
                    }}
                  >
                    {paymentCities.map((city) => (
                      <option key={city.id} value={city.id}>
                        {city.name} · 金 {formatNumber(city.gold)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="slider-field">
                  <label htmlFor="captive-gold">礼金</label>
                  <input
                    id="captive-gold"
                    type="range"
                    min={minGold}
                    max={Math.max(minGold, affordableMax)}
                    step={50}
                    value={effectiveGold}
                    onChange={(event) => setGold(Number(event.target.value))}
                  />
                  <strong>{formatNumber(effectiveGold)}</strong>
                </div>
                <p className="muted">
                  成功率约 {chance?.ok === true ? `${Math.round(chance.chance * 100)}%` : '—'}；
                  礼金越高越容易归降。
                </p>

                <div className="captive-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={!persuadeAvailability.ok}
                    title={persuadeAvailability.ok ? undefined : persuadeAvailability.message}
                    onClick={handlePersuade}
                  >
                    招降
                  </button>
                  <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
                    收押
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      selected !== undefined &&
                      setPending({ kind: 'release', officerId: selected.officerId })
                    }
                  >
                    释放
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() =>
                      selected !== undefined &&
                      setPending({ kind: 'execute', officerId: selected.officerId })
                    }
                  >
                    处决
                  </button>
                </div>

                {pending !== null && (
                  <div
                    className={`policy-confirm${pending.kind === 'execute' ? ' danger' : ''}`}
                    role="alertdialog"
                    aria-label="确认俘虏操作"
                  >
                    <p>
                      {pending.kind === 'execute'
                        ? `确认处决「${game.officers[pending.officerId]?.name ?? pending.officerId}」？处决将提高声望但恶化外交。`
                        : `确认释放「${game.officers[pending.officerId]?.name ?? pending.officerId}」？释放将提高声望。`}
                    </p>
                    <div className="policy-confirm-actions">
                      <button
                        type="button"
                        className={pending.kind === 'execute' ? 'danger' : 'primary'}
                        onClick={confirmPending}
                      >
                        确认
                      </button>
                      <button type="button" className="ghost" onClick={closePending}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {notice !== null && (
            <p className={notice.tone === 'error' ? 'error' : 'action-notice'} role="status">
              {notice.text}
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
