/** UI 数字格式化：统一千分位与“万”单位，避免各面板各写一套。 */

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('zh-CN');
}

export function formatWan(value: number): string {
  return `${Math.round(value / 10000)} 万`;
}
