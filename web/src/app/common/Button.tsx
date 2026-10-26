/**
 * 通用按钮（P3-10）：统一 primary/ghost/danger 变体、禁用原因与 loading 态。
 * 任何 disabled 都应通过 reason/title 给出鼠标可读原因。
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** 禁用原因；仅 disabled 时作为 title 兜底。 */
  reason?: string;
  loading?: boolean;
  children: ReactNode;
}

export default function Button({
  variant = 'primary',
  reason,
  loading = false,
  disabled = false,
  title,
  className,
  children,
  ...rest
}: ButtonProps) {
  const classes = [variant, 'ui-button', className].filter(Boolean).join(' ');

  return (
    <button
      {...rest}
      type={rest.type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      title={title ?? (disabled || loading ? (reason ?? '当前不可用') : undefined)}
    >
      {children}
    </button>
  );
}
