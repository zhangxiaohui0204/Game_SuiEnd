/**
 * 结束回合检查清单弹窗（P1-07，GAME_DESIGN §7.3）。
 * 缺粮/欠饷为必须处理项，始终展示；未执行内政与太守空缺可勾选“本月不再提示”。
 * 确认只负责回调，真正的写入仍由父组件的 dispatch({ type: 'turn.end' }) 完成。
 */
import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { GameDate } from '../../core/types';
import type { TurnChecklist } from '../../core/turnChecklist';

interface TurnChecklistDialogProps {
  open: boolean;
  checklist: TurnChecklist;
  fromDate: GameDate;
  nextDate: GameDate;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export default function TurnChecklistDialog({
  open,
  checklist,
  fromDate,
  nextDate,
  onOpenChange,
  onConfirm
}: TurnChecklistDialogProps) {
  const [hideOptional, setHideOptional] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const showOptional = !hideOptional && checklist.optional.length > 0;
  const empty = checklist.critical.length === 0 && checklist.optional.length === 0;

  // 每次重新打开都恢复可点击；确认后到关闭前的重复点击不能连续结算两个月。
  useEffect(() => {
    if (open) {
      setConfirming(false);
    }
  }, [open]);

  const handleConfirm = (): void => {
    if (confirming) {
      return;
    }
    setConfirming(true);
    onConfirm();
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="turn-dialog-overlay" />
        <Dialog.Content className="turn-dialog">
          <Dialog.Title className="turn-dialog-title">结束回合</Dialog.Title>
          <Dialog.Description className="muted">
            {fromDate.year} 年 {fromDate.month} 月 → {nextDate.year} 年 {nextDate.month} 月
            {checklist.critical.length > 0 ? ' · 存在必须处理的警告' : ' · 结算完成后进入下月'}
          </Dialog.Description>

          {empty && <p className="muted">本月状态平稳，可以结束回合。</p>}

          {checklist.critical.length > 0 && (
            <section className="checklist-section" aria-label="必须处理">
              <h3>必须处理</h3>
              <ul className="checklist-list critical">
                {checklist.critical.map((item) => (
                  <li key={item.id}>
                    <span className="checklist-dot" aria-hidden="true" />
                    {item.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {checklist.optional.length > 0 && (
            <section className="checklist-section" aria-label="建议检查">
              <h3>建议检查</h3>
              <label className="checklist-toggle">
                <input
                  type="checkbox"
                  checked={hideOptional}
                  onChange={(event) => setHideOptional(event.target.checked)}
                />
                本月不再提示
              </label>
              {showOptional && (
                <ul className="checklist-list">
                  {checklist.optional.map((item) => (
                    <li key={item.id}>{item.message}</li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <div className="turn-dialog-actions">
            <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={confirming}
              title={confirming ? '正在结算本月…' : undefined}
              onClick={handleConfirm}
            >
              确认结束
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
