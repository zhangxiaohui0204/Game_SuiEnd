/** 通用页签（P3-10）：统一 role/aria-selected 与点击切换，不依赖键盘。 */
import type { ReactNode } from 'react';

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
}

interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  tabClassName?: string;
}

export default function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className,
  tabClassName = 'ui-tab'
}: TabsProps<T>) {
  return (
    <div className={className} role="tablist" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={value === item.value}
          className={`${tabClassName}${value === item.value ? ' active' : ''}`}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.count !== undefined && item.count > 0 ? ` ${item.count}` : ''}
        </button>
      ))}
    </div>
  );
}
