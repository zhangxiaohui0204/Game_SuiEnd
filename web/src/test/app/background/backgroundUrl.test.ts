import { describe, expect, it } from 'vitest';
import { joinBackgroundUrl } from '../../../app/background/backgroundUrl';

describe('joinBackgroundUrl', () => {
  it('base 为 / 时只有一个斜杠', () => {
    expect(joinBackgroundUrl('/', 'city/city_plain.webp')).toBe(
      '/backgrounds/city/city_plain.webp'
    );
  });

  it('base 为 /game/ 时保留子路径且不出现双斜杠', () => {
    const url = joinBackgroundUrl('/game/', 'main/main_default.webp');

    expect(url).toBe('/game/backgrounds/main/main_default.webp');
    expect(url.includes('//')).toBe(false);
  });

  it('base 缺少结尾斜杠时补一个', () => {
    expect(joinBackgroundUrl('/game', 'main/main_default.webp')).toBe(
      '/game/backgrounds/main/main_default.webp'
    );
  });

  it('相对路径带前导斜杠时归一化', () => {
    expect(joinBackgroundUrl('/', '/main/main_default.webp')).toBe(
      '/backgrounds/main/main_default.webp'
    );
  });
});
