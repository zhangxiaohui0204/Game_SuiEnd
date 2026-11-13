import { describe, expect, it } from 'vitest';
import biosJson from '../../app/personnel/officerBios.json';
import { getOfficerBio, officerBioCount } from '../../app/personnel/officerBios';
import officersJson from '../../../public/data/officers.json';

const BIOS: Record<string, string> = biosJson.bios;
const officers = new Map(officersJson.map((officer) => [officer.id, officer]));

/** 第一批 10 人：与立绘第一批同名单。 */
const FIRST_BATCH = [
  'li_yuan',
  'wang_shichong',
  'dou_jiande',
  'yang_guang',
  'li_mi',
  'du_fuwei',
  'li_shimin',
  'li_jing',
  'wei_zheng',
  'qin_shubao'
];

/** 第三批 20 人：12 名在野贤才 + 8 名势力代表。 */
const BATCH3 = [
  'yan_shigu',
  'kong_yingda',
  'yu_shinan',
  'chu_liang',
  'li_baiyao',
  'yu_zhining',
  'zhang_liang',
  'niu_jinda',
  'gongsun_wuda',
  'xue_wanjun',
  'liu_shili',
  'li_junxian',
  'li_jiancheng',
  'li_xiaogong',
  'duan_da',
  'yang_gongqing',
  'lai_hu_er',
  'yu_wenshu',
  'qu_tutong',
  'liu_heita'
];

describe('officerBios.json', () => {
  it('首批与第三批共 30 人全部登记', () => {
    expect(officerBioCount()).toBeGreaterThanOrEqual(30);
    for (const id of [...FIRST_BATCH, ...BATCH3]) {
      expect(BIOS[id], `${id} 缺少生平`).toBeDefined();
    }
  });

  it('每条 60–120 字且不含 HTML', () => {
    const invalid: string[] = [];
    for (const [id, text] of Object.entries(BIOS)) {
      const length = [...text].length;
      if (length < 60 || length > 120) {
        invalid.push(`${id}：${length} 字`);
      }
      if (/<[a-z/]/i.test(text)) {
        invalid.push(`${id}：含 HTML 标签`);
      }
    }
    expect(invalid).toEqual([]);
  });

  it('所有 id 都能在 officers.json 中找到', () => {
    const unknown = Object.keys(BIOS).filter((id) => !officers.has(id));
    expect(unknown).toEqual([]);
  });

  it('未登记人物返回 undefined，不抛错', () => {
    expect(getOfficerBio('cheng_yaojin')).toBeUndefined();
    expect(getOfficerBio('unknown_officer')).toBeUndefined();
  });
});
