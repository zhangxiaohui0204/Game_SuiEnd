import { describe, expect, it } from 'vitest';
import { resolveBackground } from '../../../app/background/resolveBackground';
import type { BackgroundManifest } from '../../../app/background/manifestSchema';
import { createManifestFixture } from './manifestFixture';

const manifest = createManifestFixture();

describe('resolveBackground', () => {
  it('精确 key：byEvent 命中事件专属图', () => {
    expect(resolveBackground('event', { eventId: 'famine' }, manifest).url).toBe(
      'event/event_famine.webp'
    );
  });

  it('精确 key：byEnding 命中结局专属图', () => {
    expect(resolveBackground('ending', { endingId: 'victory' }, manifest).url).toBe(
      'ending/ending_victory.webp'
    );
  });

  it('组合 key：battle 的地形+天气命中 plain_clear', () => {
    expect(resolveBackground('battle', { terrain: 'plain', weather: 'clear' }, manifest).url).toBe(
      'battle/battle_plain_clear.webp'
    );
  });

  it('分类 key：city 的 byTerrain 返回对应地形图', () => {
    expect(resolveBackground('city', { terrain: 'river' }, manifest).url).toBe(
      'city/city_river.webp'
    );
  });

  it('分类 key：main 的 bySeason 命中季节图', () => {
    expect(resolveBackground('main', { season: 'spring' }, manifest).url).toBe(
      'main/main_spring.webp'
    );
  });

  it('未知地形落到场景默认图', () => {
    expect(resolveBackground('city', { terrain: 'swamp' }, manifest).url).toBe(
      'city/city_plain.webp'
    );
  });

  it('pass 与 desert 走别名路径', () => {
    expect(resolveBackground('city', { terrain: 'pass' }, manifest).url).toBe(
      'city/city_mountain.webp'
    );
    expect(resolveBackground('city', { terrain: 'desert' }, manifest).url).toBe(
      'city/city_plain.webp'
    );
  });

  it('缺少该场景时落到 manifest 全局默认图', () => {
    const partial = {
      ...manifest,
      scenes: { main: manifest.scenes.main, city: manifest.scenes.city }
    } as unknown as BackgroundManifest;

    expect(resolveBackground('diplomacy', {}, partial).url).toBe('main/main_default.webp');
  });

  it('全部候选都被 skip 时返回无图，并带 manifest 渐变', () => {
    const skip = new Set(['city/city_plain.webp', 'main/main_default.webp']);
    const resolution = resolveBackground('city', { terrain: 'swamp' }, manifest, skip);

    expect(resolution.url).toBeUndefined();
    expect(resolution.fallback).toBe(manifest.fallback);
  });

  it('skip 命中当前地形时改试下一条', () => {
    const skip = new Set(['city/city_river.webp']);
    expect(resolveBackground('city', { terrain: 'river' }, manifest, skip).url).toBe(
      'city/city_plain.webp'
    );
  });

  it('返回值只有 manifest 相对路径，不含域名或前导斜杠', () => {
    const { url } = resolveBackground('city', { terrain: 'hill' }, manifest);

    expect(url).toBe('city/city_hill.webp');
    expect(url?.startsWith('/')).toBe(false);
    expect(url?.includes('://')).toBe(false);
  });
});
