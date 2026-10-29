/**
 * 结算遮罩与同步结算之间的让帧（P5-03/F1）。
 * 规则层仍是一次 `turn.end` execute：这里只把 UI 状态切换放在执行前后，
 * 让“正在结算”遮罩先上屏，避免把回合流水线拆成异步而破坏确定性。
 */
export function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}
