// web/scripts/check-docs.mjs
/**
 * 文档一致性护栏：断言「文档描述的命令清单」与 `core/types.ts` 的 `Command` 联合类型一致。
 *
 * 存在理由（P5-04 §6.54）：`check:arch` 守住了代码分层，但没有任何机制阻止**文档与代码漂移**。
 * `01-architecture.md` 的命令清单从 P1 一直漂到 P5 才被发现——里面写着 4 个根本不存在的命令
 * （city.recruit / city.transport / army.defend / army.withdraw），同时缺了 13 个已实现命令。
 * 看文档的人不会去数命令，写代码的人不看文档，于是谁都没发现。
 *
 * 本脚本把「文档命令清单 = 代码命令联合」变成可执行断言。新增命令时必须同步改文档，
 * 若不同步，CI 直接失败。
 *
 * 纯函数 checkDocs 供单测复用；CLI 入口在文件末尾。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES_PATH = join(ROOT, 'web', 'src', 'core', 'types.ts');

/** 命令域名白名单：只有这些前缀才算「命令」，避免把 `state.rng` 这类路径误判为命令。 */
export const COMMAND_DOMAINS = [
  'city',
  'turn',
  'army',
  'personnel',
  'policy',
  'diplomacy',
  'event',
  'intel',
  'settings',
  'succession',
  'ai'
];

/** 命令名形状：`域名.动作`，域名必须在白名单内。 */
function isCommandName(candidate) {
  const dot = candidate.indexOf('.');
  if (dot <= 0) {
    return false;
  }
  return COMMAND_DOMAINS.includes(candidate.slice(0, dot));
}

/** 从 `Command` 联合类型块里提取所有 `type: 'x.y'`。 */
export function extractCommandTypes(typesSource) {
  const start = typesSource.indexOf('export type Command =');
  if (start < 0) {
    throw new Error('types.ts 中找不到 `export type Command =`');
  }
  const endMarker = 'export type CommandResult';
  const end = typesSource.indexOf(endMarker, start);
  const block = end < 0 ? typesSource.slice(start) : typesSource.slice(start, end);
  const found = new Set();
  const re = /type:\s*'([a-z]+\.[a-zA-Z]+)'/g;
  let match;
  while ((match = re.exec(block)) !== null) {
    // 代码侧**不做**域名过滤：新增 `probe.xxx` 这类新域名命令也必须被检查到，
    // 否则「加了个新命名空间的命令」会静默绕过文档守卫。
    found.add(match[1]);
  }
  return [...found].sort();
}

/**
 * 校验单个文档章节的命令覆盖面。
 * 返回 { missing, extra, docCount, actualCount }，两者皆空才算通过。
 */
export function compareCommandSection(docSource, sectionStart, sectionEnd, actual) {
  const start = docSource.indexOf(sectionStart);
  if (start < 0) {
    throw new Error(`文档中找不到章节标记：${sectionStart}`);
  }
  const end = docSource.indexOf(sectionEnd, start);
  const block = end < 0 ? docSource.slice(start) : docSource.slice(start, end);

  const docCommands = new Set();
  // 同时匹配 TS 片段里的 `type: 'x.y'` 与表格里的反引号命令 `` `x.y` ``
  const typeRe = /type:\s*'([a-z]+\.[a-zA-Z]+)'/g;
  const tableRe = /`([a-z]+\.[a-zA-Z]+)`/g;
  let m;
  // 文档侧用「代码集合优先」判定：只要该名字确实是代码里的命令，就计入；
  // 否则再看域名白名单（用于识别 `probe.*` 这类新增域名，同时挡掉 `state.rng` 这类路径）。
  const actualSet = new Set(actual);
  const accept = (name) => actualSet.has(name) || isCommandName(name);
  while ((m = typeRe.exec(block)) !== null) {
    if (accept(m[1])) docCommands.add(m[1]);
  }
  while ((m = tableRe.exec(block)) !== null) {
    if (accept(m[1])) docCommands.add(m[1]);
  }

  return {
    missing: [...actualSet].filter((c) => !docCommands.has(c)).sort(),
    extra: [...docCommands].filter((c) => !actualSet.has(c)).sort(),
    docCount: docCommands.size,
    actualCount: actualSet.size
  };
}
/** 文档一致性检查清单；每项描述一个「必须与代码同步」的文档段落。 */
export const DOC_TARGETS = [
  {
    file: join(ROOT, 'docs', 'code-design', '01-architecture.md'),
    label: '01-architecture.md §7.1 命令类型',
    sectionStart: '### 7.1 命令类型',
    sectionEnd: '### 7.3 命令目录'
  },
  {
    file: join(ROOT, 'docs', 'code-design', '01-architecture.md'),
    label: '01-architecture.md §7.3 命令目录',
    sectionStart: '### 7.3 命令目录',
    sectionEnd: '## 8. 运行时序'
  }
];

/**
 * @param {{typesSource: string, docs: Array<{label: string, source: string, sectionStart: string, sectionEnd: string}>}} input
 * @returns {{label: string, missing: string[], extra: string[], docCount: number, actualCount: number}[]}
 */
export function checkDocs({ typesSource, docs }) {
  const actual = extractCommandTypes(typesSource);
  return docs.map((doc) => ({
    label: doc.label,
    ...compareCommandSection(doc.source, doc.sectionStart, doc.sectionEnd, actual)
  }));
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const typesSource = readFileSync(TYPES_PATH, 'utf-8');
  const docs = DOC_TARGETS.map((target) => ({
    label: target.label,
    sectionStart: target.sectionStart,
    sectionEnd: target.sectionEnd,
    source: readFileSync(target.file, 'utf-8')
  }));

  const results = checkDocs({ typesSource, docs });
  let failed = 0;
  for (const result of results) {
    if (result.missing.length === 0 && result.extra.length === 0) {
      console.log(`✓ ${result.label}：${result.docCount}/${result.actualCount} 命令一致`);
      continue;
    }
    failed += 1;
    console.error(`✗ ${result.label}`);
    if (result.missing.length > 0) {
      console.error(`  文档缺失（代码已实现但文档未列）：${result.missing.join('、')}`);
    }
    if (result.extra.length > 0) {
      console.error(`  文档多出（代码中不存在）：${result.extra.join('、')}`);
    }
  }

  if (failed > 0) {
    console.error(
      `check:docs 失败：${failed} 处不同步。新增/删除命令时请同步 docs/code-design/01-architecture.md 的 §7.1 与 §7.3。`
    );
    process.exit(1);
  }
  console.log('check:docs 通过：文档命令清单与 types.ts 一致');
}
