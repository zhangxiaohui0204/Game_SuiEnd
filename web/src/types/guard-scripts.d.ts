/**
 * 允许直接 import 无类型声明的 Node ESM 护栏脚本（`scripts/*.mjs`）。
 *
 * 这些脚本的纯函数被单元测试直接调用，但它们不参与 tsc 编译。
 * 若用 `@ts-expect-error` 压制，prettier 拆行会让指令失效（TS2578），
 * 因此在这里给被测试用到的导出补最小签名（签名与脚本实现一致）。
 *
 * 注意：本文件不得出现顶层 import/export，否则会被视为模块，
 * 其中的 `declare module` 将变成模块声明而非全局扩充。
 */

declare module '*.mjs' {
  export type ArchViolation = {
    file: string;
    line: number;
    rule: string;
    message: string;
  };

  export type CommandSectionResult = {
    missing: string[];
    extra: string[];
    docCount: number;
    actualCount: number;
  };

  export type DocsCheckResult = CommandSectionResult & { label: string };

  export type DocsTarget = {
    label: string;
    source: string;
    sectionStart: string;
    sectionEnd: string;
  };

  export const checkArch: (files: { path: string; content: string }[]) => ArchViolation[];
  export const collectSrcFiles: () => { path: string; content: string }[];
  export const extractCommandTypes: (typesSource: string) => string[];
  export const compareCommandSection: (
    docSource: string,
    sectionStart: string,
    sectionEnd: string,
    actual: string[]
  ) => CommandSectionResult;
  export const checkDocs: (input: { typesSource: string; docs: DocsTarget[] }) => DocsCheckResult[];
  export const COMMAND_DOMAINS: string[];
}
