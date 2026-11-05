/**
 * 背景图 URL 拼接（P6-01）。
 *
 * manifest 里只存相对 `backgrounds/` 的路径；这里负责把 Vite 的 base 与相对路径
 * 拼成只有一个斜杠的 URL。单独成文件是为了让 `resolveBackground` 保持纯函数，
 * 不在解析逻辑里读 `import.meta`。
 */
export function joinBackgroundUrl(base: string, relativePath: string): string {
  const left = base.endsWith('/') ? base : `${base}/`;
  const right = relativePath.replace(/^\/+/, '');
  return `${left}backgrounds/${right}`;
}
