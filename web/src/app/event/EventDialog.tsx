/**
 * 事件弹窗（P3-07）：立绘、文本、2–4 选项、后果预览、确认后执行。
 * 选项单击只高亮，必须再点“确认选择”才发 event.choose，避免误触。
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { formatNumber } from '../format';
import OfficerPortrait from '../personnel/OfficerPortrait';
import { useGameStore } from '../store/gameStore';

interface EventDialogProps {
  eventId: string;
  queueCount: number;
  onResolved: (eventId: string, optionId: string) => void;
  onClose: () => void;
}

type NumericEffectKey =
  'gold' | 'food' | 'prestige' | 'legitimacy' | 'morale' | 'order' | 'loyalty';

const EFFECT_LABELS: Array<{ key: NumericEffectKey; label: string }> = [
  { key: 'gold', label: '金' },
  { key: 'food', label: '粮' },
  { key: 'prestige', label: '声望' },
  { key: 'legitimacy', label: '正统' },
  { key: 'morale', label: '民心' },
  { key: 'order', label: '治安' },
  { key: 'loyalty', label: '忠诚' }
];

export default function EventDialog({
  eventId,
  queueCount,
  onResolved,
  onClose
}: EventDialogProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedOptionId(null);
    setNotice(null);
  }, [eventId]);

  if (!game || !data) {
    return null;
  }

  const config = data.balance.events.find((event) => event.id === eventId);
  if (config === undefined) {
    return null;
  }

  const faction = game.factions[game.playerFactionId];
  const ruler = faction === undefined ? undefined : game.officers[faction.rulerId];
  const selected =
    selectedOptionId === null
      ? undefined
      : config.options.find((option) => option.id === selectedOptionId);
  const command =
    selectedOptionId === null
      ? null
      : { type: 'event.choose' as const, eventId, optionId: selectedOptionId };
  const availability = command === null ? null : can(command);

  const confirm = (): void => {
    if (command === null) {
      return;
    }
    const result = dispatch(command);
    if (!result.ok) {
      setNotice(`${result.code} · ${result.message}`);
      return;
    }
    onResolved(eventId, command.optionId);
  };

  return (
    <Dialog.Root open onOpenChange={() => undefined}>
      <Dialog.Portal>
        <Dialog.Overlay className="event-dialog-overlay" />
        <Dialog.Content className="event-dialog" aria-label="事件">
          <header className="event-dialog-head">
            <span className="event-queue">待处理事件 {queueCount} 个</span>
            <span className="event-category">
              {config.category === 'historical'
                ? '历史事件'
                : config.category === 'random'
                  ? '随机事件'
                  : '降级事件'}
            </span>
            <span className="event-year">
              {game.date.year} 年 {game.date.month} 月
            </span>
            <button type="button" className="ghost" onClick={onClose}>
              稍后处理
            </button>
          </header>

          <div className="event-dialog-body">
            <div className="event-portrait">
              {ruler !== undefined ? (
                <OfficerPortrait
                  officerId={ruler.id}
                  name={ruler.name}
                  factionColor={faction?.color}
                  size="lg"
                />
              ) : (
                <div className="portrait-placeholder" aria-hidden="true">
                  史
                </div>
              )}
              <span className="event-speaker">{ruler?.name ?? '史官'}</span>
            </div>

            <div className="event-copy">
              <p className="eyebrow">事件</p>
              <Dialog.Title className="event-title">{config.name}</Dialog.Title>
              <Dialog.Description className="event-description">
                {config.description}
              </Dialog.Description>

              <div className="event-options" role="group" aria-label="事件选项">
                {config.options.map((option) => {
                  const active = selectedOptionId === option.id;
                  const optionAvailability = can({
                    type: 'event.choose',
                    eventId,
                    optionId: option.id
                  });
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`event-option${active ? ' selected' : ''}`}
                      aria-pressed={active}
                      disabled={!optionAvailability.ok}
                      title={optionAvailability.ok ? undefined : optionAvailability.message}
                      onClick={() => {
                        setSelectedOptionId(option.id);
                        setNotice(null);
                      }}
                    >
                      <span className="event-option-label">{option.label}</span>
                      <span className="event-option-description">{option.description}</span>
                    </button>
                  );
                })}
              </div>

              {selected !== undefined && (
                <div className="event-preview" aria-label="选项后果预览">
                  <span className="event-preview-label">后果预览</span>
                  <p>{selected.description}</p>
                  <div className="event-effects">
                    {EFFECT_LABELS.filter(
                      (effect) => selected.effects[effect.key] !== undefined
                    ).map((effect) => {
                      const value = selected.effects[effect.key];
                      if (typeof value !== 'number') {
                        return null;
                      }
                      return (
                        <span
                          className={`event-effect${value < 0 ? ' negative' : ' positive'}`}
                          key={effect.key}
                        >
                          {effect.label} {value > 0 ? '+' : ''}
                          {formatNumber(value)}
                        </span>
                      );
                    })}
                    {selected.effects.setFlag !== undefined && (
                      <span className="event-effect flag">设置 {selected.effects.setFlag}</span>
                    )}
                    {selected.effects.schedule !== undefined && (
                      <span className="event-effect flag">
                        {selected.effects.schedule.months} 月后触发
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="event-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={!availability?.ok}
                  title={
                    availability === null
                      ? '请先选择一个选项'
                      : availability.ok === false
                        ? availability.message
                        : undefined
                  }
                  onClick={confirm}
                >
                  确认选择
                </button>
                <span className="muted">先点选项查看后果，再确认；本轮不会自动替你选择。</span>
              </div>
              {notice !== null && (
                <p className="error" role="alert">
                  {notice}
                </p>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
