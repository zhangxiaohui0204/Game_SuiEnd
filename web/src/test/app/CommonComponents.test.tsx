// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Button from '../../app/common/Button';
import EmptyState from '../../app/common/EmptyState';
import Modal from '../../app/common/Modal';
import StatBar from '../../app/common/StatBar';
import Tabs from '../../app/common/Tabs';
import Toast from '../../app/common/Toast';
import Tooltip from '../../app/common/Tooltip';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  }
});

afterEach(() => {
  cleanup();
});

function TabHarness() {
  const [value, setValue] = useState<'one' | 'two'>('one');
  return (
    <Tabs
      items={[
        { value: 'one', label: '第一' },
        { value: 'two', label: '第二' }
      ]}
      value={value}
      onChange={setValue}
      label="测试页签"
    />
  );
}

describe('P3-10 通用组件', () => {
  it('Button 统一禁用原因与 loading 态', () => {
    const { rerender } = render(
      <Button variant="ghost" disabled reason="条件不足">
        执行
      </Button>
    );
    const button = screen.getByRole('button', { name: '执行' });
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('title')).toBe('条件不足');

    rerender(<Button loading>执行</Button>);
    const loading = screen.getByRole('button', { name: '执行' });
    expect(loading).toHaveProperty('disabled', true);
    expect(loading.getAttribute('aria-busy')).toBe('true');
  });

  it('Tabs 切换 aria-selected，EmptyState/Toast 角色正确', async () => {
    const user = userEvent.setup();
    render(<TabHarness />);

    expect(screen.getByRole('tab', { name: '第一' }).getAttribute('aria-selected')).toBe('true');
    await user.click(screen.getByRole('tab', { name: '第二' }));
    expect(screen.getByRole('tab', { name: '第二' }).getAttribute('aria-selected')).toBe('true');

    render(<EmptyState title="没有数据" description="换个筛选条件" />);
    expect(screen.getByRole('status').textContent).toContain('没有数据');

    render(<Toast tone="error">保存失败</Toast>);
    expect(screen.getByRole('alert').textContent).toContain('保存失败');
  });

  it('Modal 可关闭，StatBar 暴露 meter 语义', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Modal open onOpenChange={onOpenChange} title="测试弹窗" description="说明">
        <p>内容</p>
      </Modal>
    );

    expect(screen.getByRole('dialog', { name: '测试弹窗' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '关闭' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('StatBar 暴露 meter 语义', () => {
    render(<StatBar label="农业" value={55} />);
    expect(screen.getByRole('meter', { name: '农业' }).getAttribute('aria-valuenow')).toBe('55');
  });

  it('Tooltip hover 后显示说明', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="悬停说明">
        <button type="button">目标</button>
      </Tooltip>
    );

    await user.hover(screen.getByRole('button', { name: '目标' }));
    expect((await screen.findByRole('tooltip')).textContent).toContain('悬停说明');
  });
});
