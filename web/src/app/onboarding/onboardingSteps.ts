/**
 * 首月引导文案（P4-11）：引导条与图鉴帮助面板共用同一份数据，
 * 避免"两处各写一遍"导致措辞漂移。纯数据，便于断言与后续抽到内容层。
 */
export interface OnboardingStep {
  id: string;
  title: string;
  body: string;
}

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    id: 'pick-city',
    title: '选一座城',
    body: '点击地图上的任意己方城池，右侧会打开城池面板；太守所在城的内政效率最高。'
  },
  {
    id: 'develop',
    title: '做一件内政',
    body: '在「内政」页选一条指令（如开垦）→ 执行 → 确认。每城每月只能执行 1 条。'
  },
  {
    id: 'end-turn',
    title: '结束回合',
    body: '点右上「结束回合」；检查清单会提示缺粮、欠饷、未执行内政与太守空缺。'
  },
  {
    id: 'save',
    title: '存档自动完成',
    body: '结算后自动写入当前槽位；回主菜单可从 3 个槽位继续。开局只有 617 年正月。'
  }
] as const;
