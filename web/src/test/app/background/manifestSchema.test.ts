import { describe, expect, it } from 'vitest';
import { backgroundManifestSchema } from '../../../app/background/manifestSchema';
import { createManifestFixture } from './manifestFixture';

describe('backgroundManifestSchema', () => {
  it('合法 manifest 通过校验', () => {
    expect(backgroundManifestSchema.safeParse(createManifestFixture()).success).toBe(true);
  });

  it('缺少 scenes 时失败', () => {
    const manifest: Record<string, unknown> = { ...createManifestFixture() };
    delete manifest.scenes;

    expect(backgroundManifestSchema.safeParse(manifest).success).toBe(false);
  });

  it('路径不是字符串时失败', () => {
    const manifest = createManifestFixture();
    const broken = { ...manifest, default: 42 };

    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });

  it('city.byTerrain 缺 desert 时失败', () => {
    const manifest = createManifestFixture();
    const { desert, ...rest } = manifest.scenes.city.byTerrain;
    const broken = {
      ...manifest,
      scenes: { ...manifest.scenes, city: { ...manifest.scenes.city, byTerrain: rest } }
    };

    expect(desert).toBe('city/city_desert.webp');
    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });

  it('city.byTerrain 缺 pass 时失败', () => {
    const manifest = createManifestFixture();
    const { pass, ...rest } = manifest.scenes.city.byTerrain;
    const broken = {
      ...manifest,
      scenes: { ...manifest.scenes, city: { ...manifest.scenes.city, byTerrain: rest } }
    };

    expect(pass).toBe('city/city_pass.webp');
    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });

  it('路径含 .. 时失败', () => {
    const manifest = createManifestFixture();
    const broken = { ...manifest, default: '../main/main_default.webp' };

    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });

  it('路径带前导斜杠时失败', () => {
    const manifest = createManifestFixture();
    const broken = { ...manifest, default: '/main/main_default.webp' };

    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });

  it('绝对 URL 时失败', () => {
    const manifest = createManifestFixture();
    const broken = { ...manifest, default: 'https://example.com/main_default.webp' };

    expect(backgroundManifestSchema.safeParse(broken).success).toBe(false);
  });
});
