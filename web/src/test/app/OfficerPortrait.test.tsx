// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import OfficerPortrait from '../../app/personnel/OfficerPortrait';
import type { PortraitProvider } from '../../app/personnel/portraitProvider';

afterEach(() => {
  cleanup();
});

describe('OfficerPortrait', () => {
  it('清单外人物使用占位立绘，不产生 img 破图', () => {
    render(<OfficerPortrait officerId="unknown_officer" name="无名" />);

    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('无')).toBeTruthy();
  });

  it('清单内人物的小尺寸使用头像图', () => {
    render(<OfficerPortrait officerId="li_shimin" name="李世民" />);

    const image = screen.getByRole('img', { name: '李世民' });
    expect(image.getAttribute('src')).toContain('/portraits/li_shimin/avatar.webp');
  });

  it('清单内人物的大尺寸使用 2:3 立绘', () => {
    render(<OfficerPortrait officerId="li_shimin" name="李世民" size="lg" />);

    const image = screen.getByRole('img', { name: '李世民' });
    expect(image.getAttribute('src')).toContain('/portraits/li_shimin/base.webp');
  });

  it('图片加载失败时回落到占位立绘', () => {
    const provider: PortraitProvider = {
      get: () => ({ kind: 'image', url: '/portraits/missing.webp' })
    };
    render(<OfficerPortrait officerId="li_shimin" name="李世民" provider={provider} />);

    const image = screen.getByRole('img', { name: '李世民' });
    fireEvent.error(image);

    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('李')).toBeTruthy();
  });
});
