import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import portraitManifest from '../../app/personnel/portraitManifest.json';
import factionsJson from '../../../public/data/factions.json';

describe('portraitManifest.json', () => {
  it('第一阶段恰好 10 人，且覆盖全部势力的君主', () => {
    const ids = Object.keys(portraitManifest.portraits);
    expect(ids).toHaveLength(10);

    const missingRulers = factionsJson
      .map((faction) => faction.rulerId)
      .filter((rulerId) => !ids.includes(rulerId));
    expect(missingRulers).toEqual([]);
  });

  it('每人引用的立绘与头像都实际存在', () => {
    const missing: string[] = [];
    for (const entry of Object.values(portraitManifest.portraits)) {
      for (const url of [entry.base, entry.avatar]) {
        const relative = url.replace(/^\/portraits\//, '');
        if (!existsSync(join(process.cwd(), 'public', 'portraits', relative))) {
          missing.push(url);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
