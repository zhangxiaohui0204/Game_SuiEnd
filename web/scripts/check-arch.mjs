// web/scripts/check-arch.mjs
// 架构不变量断言（spec: docs/superpowers/specs/2026-10-29-arch-governance-design.md §3.1）。
// 纯函数 checkArch 供单测复用；CLI 入口在文件末尾。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function listFiles(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listFiles(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

function layerOf(srcRel) {
  if (srcRel.startsWith('contracts/') || srcRel === 'contracts') return 'contracts';
  if (srcRel.startsWith('core/') || srcRel === 'core') return 'core';
  if (srcRel.startsWith('data/') || srcRel === 'data') return 'data';
  if (srcRel.startsWith('app/') || srcRel === 'app') return 'app';
  return 'other';
}

const IMPORT_RE = /import\s+(type\s+)?[\s\S]*?from\s*['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g;
const EXPORT_FROM_RE = /export\s+(type\s+)?[\s\S]*?from\s*['"]([^'"]+)['"]/g;

function lineOf(content, index) {
  return content.slice(0, index).split('\n').length;
}

/**
 * 注释剥离（保行号）：避免注释中的示例代码（如 JSDoc 里的 `document.`、
 * `import ... from '../app/...'`）触发假阳性违规。
 * - 块注释替换为等量空白但保留换行，行号不变；
 * - 行注释整段移除（不含换行，行号不变）；
 * - `(^|[^:])` 保护 URL 里的 `http://` 不被误当行注释。
 * 已知边界：模板字符串内的 `//` 会被误剥，属护栏可接受误差。
 */
function stripComments(src) {
  const withoutBlock = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return withoutBlock.replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function specHasSegment(spec, seg) {
  const parts = spec.replace(/\.(js|mjs|ts|tsx)$/, '').split('/');
  return parts.includes(seg);
}

/**
 * @param {{path: string, content: string}[]} files  path 为 src 下 posix 相对路径
 * @returns {{file: string, line: number, rule: string, message: string}[]}
 */
export function checkArch(files) {
  const violations = [];
  const BARE_BANNED_IN_CORE = /^(react|react-dom|zustand)(\/|$)|^@radix-ui\//;
  const API_BANNED_IN_CORE = [
    /(^|[^\w.$])document\s*\./,
    /(^|[^\w.$])window\s*\./,
    /(^|[^\w.$])localStorage\s*\./
  ];
  // 无已知豁免：save.ts 的形状校验已外移至 contracts 共享契约层（2026-10-29）。
  const KNOWN_EXCEPTIONS = new Set();

  for (const { path, content: rawContent } of files) {
    const content = stripComments(rawContent);
    const layer = layerOf(path);
    const inCore = layer === 'core';
    const inData = layer === 'data';

    if (inCore && !path.endsWith('core/rng.ts')) {
      const idx = content.search(/Math\.random|Date\.now/);
      if (idx >= 0) {
        violations.push({
          file: path,
          line: lineOf(content, idx),
          rule: 'R2',
          message: 'core 只允许 rng.ts 使用 Math.random/Date.now'
        });
      }
    }
    if (inCore) {
      for (const re of API_BANNED_IN_CORE) {
        const m = content.match(re);
        if (m) {
          violations.push({
            file: path,
            line: lineOf(content, content.indexOf(m[0])),
            rule: 'R1',
            message: `core 禁止浏览器 API：${m[0].trim()}`
          });
        }
      }
    }

    const specs = [];
    for (const re of [IMPORT_RE, EXPORT_FROM_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(content)) !== null) {
        const spec = m[2] ?? m[3];
        if (!spec) continue;
        specs.push({ spec, isType: Boolean(m[1]), index: m.index });
      }
    }

    for (const { spec, isType, index } of specs) {
      const line = lineOf(content, index);
      const key = `${path}|`;
      if (
        layer === 'contracts' &&
        spec.startsWith('.') &&
        (specHasSegment(spec, 'app') ||
          specHasSegment(spec, 'data') ||
          specHasSegment(spec, 'core'))
      ) {
        violations.push({
          file: path,
          line,
          rule: 'R5',
          message: '契约层禁止依赖 core/data/app（只能 import zod 等第三方库）'
        });
        continue;
      }
      if (inCore && BARE_BANNED_IN_CORE.test(spec)) {
        if (!KNOWN_EXCEPTIONS.has(`${key}R1`)) {
          violations.push({ file: path, line, rule: 'R1', message: `core 禁止导入 ${spec}` });
        }
        continue;
      }
      if (inCore && spec.startsWith('.') && specHasSegment(spec, 'app')) {
        if (!KNOWN_EXCEPTIONS.has(`${key}R4`)) {
          violations.push({ file: path, line, rule: 'R4', message: 'core 禁止导入应用层' });
        }
        continue;
      }
      if (inCore && spec.startsWith('.') && specHasSegment(spec, 'data')) {
        if (!isType && !KNOWN_EXCEPTIONS.has(`${key}R4`)) {
          violations.push({
            file: path,
            line,
            rule: 'R4',
            message: 'core 只允许 type-only 导入 data（运行时值禁止）'
          });
        }
        continue;
      }
      if (inData && spec.startsWith('.') && specHasSegment(spec, 'app')) {
        violations.push({ file: path, line, rule: 'R3', message: 'data 禁止导入应用层' });
      }
    }
  }
  return violations;
}

export function collectSrcFiles() {
  return listFiles(SRC, ['.ts', '.tsx']).map((abs) => ({
    path: relative(SRC, abs).split(sep).join('/'),
    content: readFileSync(abs, 'utf-8')
  }));
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const violations = checkArch(collectSrcFiles());
  if (violations.length > 0) {
    for (const v of violations) console.error(`${v.file}:${v.line} [${v.rule}] ${v.message}`);
    console.error(`check:arch 失败：${violations.length} 处违规`);
    process.exit(1);
  }
  console.log('check:arch 通过：5 条不变量全部满足');
}
