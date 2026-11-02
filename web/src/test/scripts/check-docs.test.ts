// @vitest-environment node
/**
 * 文档护栏 check:docs 的 fixture 单测。
 *
 * 这些用例锁住的是**守卫本身的有效性**，而不是当前文档内容：
 * 1. 漂移必须被抓到（代码加了命令但文档没跟上）；
 * 2. 新增命令域名也必须被抓到（早期版本用域名白名单过滤代码侧，
 *    导致 `probe.fakeCommand` 这类新域名命令静默绕过守卫——已修）；
 * 3. 文档里的非命令路径（如 `state.rng`）不得被误判为命令。
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error 无类型声明的 Node ESM 脚本
import {
  checkDocs,
  compareCommandSection,
  extractCommandTypes
} from '../../../scripts/check-docs.mjs';

const typesOf = (...commands: string[]): string =>
  [
    'export type Command =',
    ...commands.map((c) => `  | { type: '${c}' }`),
    'export type CommandResult = unknown;'
  ].join('\n');

const docOf = (body: string): string => `### 7.1 命令类型\n${body}\n### 7.3 命令目录\n`;

describe('check:docs 提取', () => {
  it('从 Command 联合提取命令名，忽略 CommandResult 之后的内容', () => {
    const source = `${typesOf('city.develop', 'turn.end')}\nexport type Other = { type: 'should.not.count' };`;
    expect(extractCommandTypes(source)).toEqual(['city.develop', 'turn.end']);
  });

  it('找不到 Command 联合时抛错（防止静默通过）', () => {
    expect(() => extractCommandTypes('const x = 1;')).toThrow(/找不到/);
  });
});

describe('check:docs 漂移检测', () => {
  it('文档与代码一致时无 missing / extra', () => {
    const result = compareCommandSection(
      docOf("type Command =\n  | { type: 'city.develop' }\n  | { type: 'turn.end' }"),
      '### 7.1 命令类型',
      '### 7.3 命令目录',
      ['city.develop', 'turn.end']
    );
    expect(result.missing).toEqual([]);
    expect(result.extra).toEqual([]);
  });

  it('代码新增命令但文档未同步 → 报 missing', () => {
    const result = compareCommandSection(
      docOf('| `city.develop` | ... |'),
      '### 7.1 命令类型',
      '### 7.3 命令目录',
      ['city.develop', 'army.newThing']
    );
    expect(result.missing).toEqual(['army.newThing']);
  });

  it('文档写了不存在的命令 → 报 extra', () => {
    const result = compareCommandSection(
      docOf('| `city.transport` | 已删除的命令 |'),
      '### 7.1 命令类型',
      '### 7.3 命令目录',
      ['city.develop']
    );
    expect(result.extra).toEqual(['city.transport']);
  });

  it('新增命令域名（如 probe.xxx）也必须被抓到', () => {
    // 回归：早期版本在代码侧用域名白名单过滤，probe.* 会被静默忽略。
    const result = compareCommandSection(
      docOf('| `city.develop` | ... |'),
      '### 7.1 命令类型',
      '### 7.3 命令目录',
      ['city.develop', 'probe.fakeCommand']
    );
    expect(result.missing).toEqual(['probe.fakeCommand']);
  });

  it('文档中的非命令路径（state.rng）不被误判为命令', () => {
    const result = compareCommandSection(
      docOf('用 `state.rng` 取随机数；命令 `city.develop`。'),
      '### 7.1 命令类型',
      '### 7.3 命令目录',
      ['city.develop']
    );
    expect(result.extra).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  it('章节标记缺失时抛错（避免静默跳过）', () => {
    expect(() =>
      compareCommandSection('no such section', '### 7.1 命令类型', '### 7.3 命令目录', [])
    ).toThrow(/找不到章节/);
  });
});

describe('check:docs 端到端', () => {
  it('多目标时逐个报告，结果与输入顺序一致', () => {
    const results = checkDocs({
      typesSource: typesOf('city.develop', 'turn.end'),
      docs: [
        {
          label: 'A',
          source: docOf('| `city.develop` |\n| `turn.end` |'),
          sectionStart: '### 7.1 命令类型',
          sectionEnd: '### 7.3 命令目录'
        },
        {
          label: 'B',
          source: '### 7.1 命令类型\n| `city.develop` |\n### 7.3 命令目录\n',
          sectionStart: '### 7.1 命令类型',
          sectionEnd: '### 7.3 命令目录'
        }
      ]
    });
    expect(results.map((r: { label: string }) => r.label)).toEqual(['A', 'B']);
    expect(results[0].missing).toEqual([]);
    expect(results[1].missing).toEqual(['turn.end']);
  });
});
