import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifestJson from '../../../../public/backgrounds/manifest.json';

function collectImagePaths(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (value.endsWith('.webp')) {
      out.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectImagePaths(item, out);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) {
      collectImagePaths(item, out);
    }
  }
}

describe('backgrounds/manifest.json', () => {
  it('引用的每张图片都实际存在', () => {
    const paths: string[] = [];
    collectImagePaths(manifestJson, paths);
    const missing = [...new Set(paths)].filter(
      (path) => !existsSync(join(process.cwd(), 'public', 'backgrounds', path))
    );

    expect(paths.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
