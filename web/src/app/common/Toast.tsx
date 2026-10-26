/** 通用 Toast（P3-10）：success/error 两种语气，error 使用 alert 角色。 */
import type { ReactNode } from 'react';

interface ToastProps {
  tone: 'success' | 'error';
  children: ReactNode;
}

export default function Toast({ tone, children }: ToastProps) {
  return (
    <div className={`toast toast-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
