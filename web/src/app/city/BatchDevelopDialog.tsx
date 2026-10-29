/**
 * 批量内政弹窗（P4-12）：选一条指令，对全部可执行城池一次确认完成。
 * 预览与执行共用 `planBatchDevelop`，所以"可执行 N 城"与实际结果不会对不上。
 */
import { useMemo, useState } from 'react';
import { planBatchDevelop } from '../../core/batch';
import type { DevelopAction } from '../../core/types';
import Modal from '../common/Modal';
import { useGameStore } from '../store/gameStore';

interface BatchDevelopDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (message: string, tone: 'success' | 'error') => void;
}

export default function BatchDevelopDialog({
  open,
  onOpenChange,
  onDone
}: BatchDevelopDialogProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const dispatch = useGameStore((state) => state.dispatch);
  const [action, setAction] = useState<DevelopAction>('reclaim');

  const actions = useMemo(() => {
    if (!data) {
      return [];
    }
    return Object.entries(data.balance.cityAction.actions).map(([id, config]) => ({
      id: id as DevelopAction,
      name: config.name
    }));
  }, [data]);

  const plan = useMemo(() => {
    if (!game || !data) {
      return null;
    }
    return planBatchDevelop(game, game.playerFactionId, action, data.balance);
  }, [game, data, action]);

  const actionName = data?.balance.cityAction.actions[action]?.name ?? action;
  const skippedHint = plan?.skipped[0]?.message;

  const handleConfirm = (): void => {
    if (!plan || plan.targets.length === 0) {
      return;
    }
    const result = dispatch({ type: 'city.batchDevelop', action });
    if (!result.ok) {
      onDone(`批量${actionName}失败：${result.message}`, 'error');
      return;
    }
    const summary = result.events.find((event) => event.type === 'batch.completed');
    if (summary?.type === 'batch.completed') {
      onDone(
        `批量${actionName}：${summary.done} 城完成${
          summary.skipped > 0 ? `，${summary.skipped} 城跳过` : ''
        }`,
        'success'
      );
    } else {
      onDone(`批量${actionName}完成`, 'success');
    }
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="批量内政"
      description="选择一条指令，对本势力所有可执行城池一次确认完成。已执行、缺资源或缺执行人的城池会被跳过。"
      footer={
        <>
          <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={handleConfirm}
            disabled={plan === null || plan.targets.length === 0}
            title={
              plan === null || plan.targets.length === 0
                ? (skippedHint ?? '没有可执行批量指令的城池')
                : `执行 ${plan.targets.length} 座城`
            }
          >
            {plan === null ? '确认执行' : `确认执行（${plan.targets.length} 城）`}
          </button>
        </>
      }
    >
      <div className="batch-actions" role="group" aria-label="选择批量指令">
        {actions.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === action ? 'chip-button active' : 'chip-button'}
            aria-pressed={item.id === action}
            onClick={() => setAction(item.id)}
          >
            {item.name}
          </button>
        ))}
      </div>

      {plan !== null && (
        <p className="muted" role="status">
          可执行 {plan.targets.length} 城
          {plan.skipped.length > 0 ? ` · 跳过 ${plan.skipped.length} 城` : ''}
          {skippedHint !== undefined ? `（例：${skippedHint}）` : ''}
        </p>
      )}
    </Modal>
  );
}
