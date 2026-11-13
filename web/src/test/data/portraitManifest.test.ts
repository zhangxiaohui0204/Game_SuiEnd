import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import portraitManifest from '../../app/personnel/portraitManifest.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import { SUI_617_SCENARIO } from '../../data/scenario';

const portraits = portraitManifest.portraits;
const startYear = SUI_617_SCENARIO.startDate.year;

describe('portraitManifest.json', () => {
  it('至少覆盖第一阶段 10 人，且包含全部势力的君主', () => {
    const ids = Object.keys(portraits);
    expect(ids.length).toBeGreaterThanOrEqual(10);

    const missingRulers = factionsJson
      .map((faction) => faction.rulerId)
      .filter((rulerId) => !ids.includes(rulerId));
    expect(missingRulers).toEqual([]);
  });

  it('每人引用的立绘与头像都实际存在', () => {
    const missing: string[] = [];
    for (const entry of Object.values(portraits)) {
      for (const url of [entry.base, entry.avatar]) {
        const relative = url.replace(/^\/portraits\//, '');
        if (!existsSync(join(process.cwd(), 'public', 'portraits', relative))) {
          missing.push(url);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('为 v2，且出生年与 officers.json 一致、开局年龄与 scenario 一致', () => {
    expect(portraitManifest.version).toBe(2);

    const officers = new Map(officersJson.map((officer) => [officer.id, officer]));
    const mismatched: string[] = [];
    for (const [id, entry] of Object.entries(portraits)) {
      const officer = officers.get(id);
      if (officer === undefined) {
        mismatched.push(`${id}：officers.json 中不存在`);
        continue;
      }
      if (entry.born !== officer.birthYear) {
        mismatched.push(`${id}：born ${entry.born} ≠ birthYear ${officer.birthYear}`);
      }
      if (entry.ageAtStart !== startYear - officer.birthYear) {
        mismatched.push(`${id}：ageAtStart ${entry.ageAtStart} ≠ ${startYear - officer.birthYear}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  it('每人都有 8 位内容版本号，供 URL 缓存失效使用', () => {
    const invalid = Object.entries(portraits)
      .filter(([, entry]) => !/^[0-9a-f]{8}$/.test(entry.rev))
      .map(([id]) => id);
    expect(invalid).toEqual([]);
  });
});
