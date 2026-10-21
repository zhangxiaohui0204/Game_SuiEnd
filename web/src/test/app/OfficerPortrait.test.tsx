// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import OfficerPortrait from '../../app/personnel/OfficerPortrait';
import type { PortraitProvider } from '../../app/personnel/portraitProvider';

afterEach(() => {
  cleanup();
});

describe('OfficerPortrait', () => {
  it('缺省使用占位立绘，不产生 img 破图', () => {
    render(<OfficerPortrait officerId="li_shimin" name="李世民" />);

    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('李')).toBeTruthy();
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
