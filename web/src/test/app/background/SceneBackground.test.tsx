// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

const { loadBackground } = vi.hoisted(() => ({ loadBackground: vi.fn() }));

vi.mock('../../../app/background/backgroundProvider', () => ({
  loadBackground: (...args: unknown[]) => loadBackground(...args)
}));

import SceneBackground from '../../../app/background/SceneBackground';

beforeEach(() => {
  loadBackground.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('SceneBackground', () => {
  it('有图时渲染 alt 为空的 img，整层对辅助技术隐藏', async () => {
    loadBackground.mockResolvedValue({
      kind: 'image',
      url: '/backgrounds/city/city_hill.webp'
    });
    const { container } = render(<SceneBackground scene="city" context={{ terrain: 'hill' }} />);

    await waitFor(() => {
      expect(container.querySelector('img')).not.toBeNull();
    });
    const image = container.querySelector('img');
    expect(image?.getAttribute('alt')).toBe('');
    expect(container.querySelector('.scene-background')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('无图时不渲染 img，也不抛异常', async () => {
    loadBackground.mockResolvedValue({ kind: 'none' });
    const { container } = render(<SceneBackground scene="main" />);

    await waitFor(() => {
      expect(loadBackground).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector('img')).toBeNull();
  });

  it('provider 抛异常时降级为无图，不把错误抛到渲染层', async () => {
    loadBackground.mockRejectedValue(new Error('manifest 不可用'));
    const { container } = render(<SceneBackground scene="main" />);

    await waitFor(() => {
      expect(loadBackground).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector('img')).toBeNull();
  });

  it('地形变化时改用新图', async () => {
    loadBackground.mockResolvedValue({
      kind: 'image',
      url: '/backgrounds/city/city_hill.webp'
    });
    const { container, rerender } = render(
      <SceneBackground scene="city" context={{ terrain: 'hill' }} />
    );
    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        '/backgrounds/city/city_hill.webp'
      );
    });

    loadBackground.mockResolvedValue({
      kind: 'image',
      url: '/backgrounds/city/city_river.webp'
    });
    rerender(<SceneBackground scene="city" context={{ terrain: 'river' }} />);

    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        '/backgrounds/city/city_river.webp'
      );
    });
  });
});
