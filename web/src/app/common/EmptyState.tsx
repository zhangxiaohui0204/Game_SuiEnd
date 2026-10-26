/** 空状态（P3-10）：标题、说明与可选操作，统一各面板的空列表表现。 */
import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}

export default function EmptyState({
  title,
  description,
  action,
  compact = false
}: EmptyStateProps) {
  return (
    <div className={compact ? 'empty-state compact' : 'empty-state'} role="status">
      <strong>{title}</strong>
      {description !== undefined && <p className="muted">{description}</p>}
      {action !== undefined && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
