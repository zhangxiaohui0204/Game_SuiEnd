import { describe, expect, it } from 'vitest';
import biosJson from '../../app/personnel/officerBios.json';
import { getOfficerBio, officerBioCount } from '../../app/personnel/officerBios';
import officersJson from '../../../public/data/officers.json';

const BIOS: Record<string, string> = biosJson.bios;
const officers = new Map(officersJson.map((officer) => [officer.id, officer]));

describe('officerBios.json', () => {
  it('全部 100 名武将均有生平', () => {
    expect(officerBioCount()).toBe(officersJson.length);
    const missing = officersJson.filter((officer) => BIOS[officer.id] === undefined);
    expect(missing.map((officer) => officer.id)).toEqual([]);
  });

  it('每条 45–120 字且不含 HTML', () => {
    const invalid: string[] = [];
    for (const [id, text] of Object.entries(BIOS)) {
      const length = [...text].length;
      if (length < 45 || length > 120) {
        invalid.push(`${id}：${length} 字`);
      }
      if (/<[a-z/]/i.test(text)) {
        invalid.push(`${id}：含 HTML 标签`);
      }
    }
    expect(invalid).toEqual([]);
  });

  it('含「本作设定」的条目必须以「史书无传/生平失考/史传阙载/名不见于正史」起首', () => {
    const prefixes = ['史书无传', '生平失考', '史传阙载', '名不见于正史'];
    const invalid = Object.entries(BIOS)
      .filter(([, text]) => text.includes('本作设定'))
      .filter(([, text]) => !prefixes.some((prefix) => text.startsWith(prefix)))
      .map(([id]) => id);

    expect(invalid).toEqual([]);
  });

  it('所有 id 都能在 officers.json 中找到', () => {
    const unknown = Object.keys(BIOS).filter((id) => !officers.has(id));
    expect(unknown).toEqual([]);
  });

  it('未登记 id 返回 undefined，不抛错', () => {
    expect(getOfficerBio('unknown_officer')).toBeUndefined();
  });
});
