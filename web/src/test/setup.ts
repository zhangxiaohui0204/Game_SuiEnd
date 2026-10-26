/**
 * jsdom 兼容垫片：Radix Tooltip/部分定位组件会访问 ResizeObserver。
 * 只影响测试环境，不进入生产包。
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
