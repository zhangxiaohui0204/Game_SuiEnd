// web/src/test/scripts/check-arch.test.ts
// 直接测纯函数 checkArch（fixture 内联，不落盘）。
import { describe, expect, it } from 'vitest';
// @ts-expect-error 无类型声明的 Node ESM 脚本
const { checkArch } = await import('../../../scripts/check-arch.mjs');

type File = { path: string; content: string };
const f = (path: string, content: string): File => ({ path, content });

describe('check:arch', () => {
  it('R1：core 导入 react 违规', () => {
    const v = checkArch([f('core/a.ts', `import { useState } from 'react';`)]);
    expect(v).toHaveLength(1);
    expect(v[0].rule).toBe('R1');
  });

  it('R1：core 调用 document 违规，属性访问 anchor.window 不误报', () => {
    const v = checkArch([
      f('core/a.ts', `const x = document.getElementById('a');\nconst y = anchor.window.from;`)
    ]);
    expect(v).toHaveLength(1);
  });

  it('R1：core 导入 @radix-ui 与 zustand 违规', () => {
    const v = checkArch([
      f('core/a.ts', `import * as Tooltip from '@radix-ui/react-tooltip';`),
      f('core/b.ts', `import { create } from 'zustand';`)
    ]);
    expect(v).toHaveLength(2);
  });

  it('R2：core 非 rng.ts 使用 Math.random 违规；rng.ts 放行', () => {
    const v = checkArch([f('core/turn.ts', `const r = Math.random();`)]);
    expect(v.map((x: { rule: string }) => x.rule)).toEqual(['R2']);
    expect(checkArch([f('core/rng.ts', `const r = Math.random();`)])).toHaveLength(0);
  });

  it('R3：data 导入 app 违规（含深层路径）', () => {
    const v = checkArch([f('data/loader.ts', `import { x } from '../app/store/gameStore';`)]);
    expect(v.map((x: { rule: string }) => x.rule)).toEqual(['R3']);
  });

  it('R4：core 运行时导入 data 违规；type-only 放行（含多行）', () => {
    const bad = checkArch([f('core/a.ts', `import { Balance } from '../data/schemas';`)]);
    expect(bad.map((x: { rule: string }) => x.rule)).toEqual(['R4']);
    const ok = checkArch([
      f('core/a.ts', `import type { Balance } from '../data/schemas';`),
      f('core/b.ts', `import type {\n  City,\n  Officer\n} from '../data/schemas';`)
    ]);
    expect(ok).toHaveLength(0);
  });

  it('R4：core 导入 app 违规', () => {
    const v = checkArch([f('core/a.ts', `import { store } from '../app/store/gameStore';`)]);
    expect(v.map((x: { rule: string }) => x.rule)).toEqual(['R4']);
  });

  it('app 层导入 core/data 不违规', () => {
    const v = checkArch([
      f(
        'app/store/gameStore.ts',
        `import type { GameData } from '../../data/schemas';\nimport { can } from '../../core/commands';`
      )
    ]);
    expect(v).toHaveLength(0);
  });

  it('R4 已收紧：core/save.ts 运行时导入 data 现为违规（形状校验已外移 contracts）', () => {
    const v = checkArch([f('core/save.ts', `import { CitySchema } from '../data/schemas';`)]);
    expect(v.map((x: { rule: string }) => x.rule)).toEqual(['R4']);
  });

  it('R5：contracts 导入 core/data/app 违规；导入 zod 不违规', () => {
    const bad = checkArch([
      f('contracts/a.ts', `import { can } from '../core/commands';`),
      f('contracts/b.ts', `import { CityStatNameSchema } from '../data/schemas';`)
    ]);
    expect(bad.map((x: { rule: string }) => x.rule)).toEqual(['R5', 'R5']);
    const ok = checkArch([f('contracts/entities.ts', `import { z } from 'zod';`)]);
    expect(ok).toHaveLength(0);
  });

  it('注释剥离：注释中的示例代码不触发假阳性', () => {
    const v = checkArch([
      f(
        'core/a.ts',
        [
          '/**',
          " * 示例：import { x } from '../app/store';",
          ' * 另见 document.getElementById 与 Math.random 的替代写法。',
          ' */',
          '// window.alert 属浏览器 API',
          'export const ok = 1;'
        ].join('\n')
      )
    ]);
    expect(v).toHaveLength(0);
  });

  it('注释剥离：URL 中的 // 不被误当行注释（否则同行后续代码被吞）', () => {
    const v = checkArch([
      f('data/a.ts', `const u = 'https://example.com/a'; import { y } from '../app/store';`)
    ]);
    expect(v.map((x: { rule: string }) => x.rule)).toEqual(['R3']);
  });
});
