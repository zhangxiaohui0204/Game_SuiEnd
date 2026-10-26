/**
 * 通用模态框（P3-10）：统一 Radix 遮罩、标题/描述、关闭按钮与 scroll。
 * 具体业务弹窗仍自行控制内容与 footer。
 */
import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  closeLabel?: string;
}

export default function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  closeLabel = '关闭'
}: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="ui-modal-overlay" />
        <Dialog.Content className={['ui-modal', className].filter(Boolean).join(' ')}>
          <header className="ui-modal-head">
            <div>
              <Dialog.Title className="ui-modal-title">{title}</Dialog.Title>
              {description !== undefined && (
                <Dialog.Description className="muted">{description}</Dialog.Description>
              )}
            </div>
            <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
              {closeLabel}
            </button>
          </header>
          <div className="ui-modal-body">{children}</div>
          {footer !== undefined && <footer className="ui-modal-footer">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
