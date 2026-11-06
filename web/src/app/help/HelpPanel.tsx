/**
 * 图鉴 / 帮助面板（P4-11）：首月四步、规则速查、历史惯性说明。
 * 首月页与引导条共用 ONBOARDING_STEPS，避免两处文案各写一套。
 */
import { useState } from 'react';
import Tabs from '../common/Tabs';
import { ONBOARDING_STEPS } from '../onboarding/onboardingSteps';

type HelpTab = 'first-month' | 'rules' | 'inertia';

const HELP_TABS = [
  { value: 'first-month' as const, label: '首月四步' },
  { value: 'rules' as const, label: '规则速查' },
  { value: 'inertia' as const, label: '历史惯性' }
];

const RULES: ReadonlyArray<{ term: string; detail: string }> = [
  {
    term: '时间',
    detail:
      '回合制：只有点「结束回合」才推进一月，内政、政策、外交期间时间不动，不会被催促；每回合结算后自动存档，另有每 60 秒一次的后台自动存档。'
  },
  {
    term: '资源',
    detail:
      '金用于内政、俸禄与外交；粮决定行军与守城；人口影响征兵上限；兵力是城池驻军；声望影响忠诚与外交；民心按月回归。'
  },
  {
    term: '内政',
    detail: '9 条指令，每城每月只能执行 1 条；预览即结算结果；太守加成与城池属性决定效率。'
  },
  {
    term: '人事',
    detail:
      '每城每月只有 1 个行动位，内政指令与「访贤纳士」共用；访贤只把人找到本城，仍需在人事 · 在野页招募才是自己人。'
  },
  {
    term: '军团',
    detail: '编成消耗驻军与粮草；行军按跳数计月；补给线被切断会持续掉士气，粮尽则溃散。'
  },
  {
    term: '外交',
    detail: '9 类动作；条约类动作次月答复；宣战会撕毁全部条约并扣声望。'
  },
  {
    term: '政策',
    detail: '3 个槽位、14 项政策；欠费只暂停进度不会废止；冲突政策不能并存。'
  },
  {
    term: '存档',
    detail:
      '3 个槽位；结束回合与每 60 秒后台自动写入活跃槽；顶部「保存」可随时手动存；有未保存进度时返回主菜单或关闭页面会提示。'
  }
];

const INERTIA_NOTES: ReadonlyArray<string> = [
  '关闭：AI 完全按当前局势决策，不参考史实。',
  '弱 / 中 / 强：史实目标的权重依次提高，默认「中」。',
  '史实只作限时、带条件的目标权重，不按时间轴播放命令。',
  '条件被破坏后该锚点永久失效，不会复活，只留下有限的复仇权重。',
  '不刷兵、不传送：AI 的每次行动仍走同一条命令总线。'
];

interface HelpPanelProps {
  onRestartOnboarding: () => void;
}

export default function HelpPanel({ onRestartOnboarding }: HelpPanelProps) {
  const [tab, setTab] = useState<HelpTab>('first-month');

  return (
    <section className="help-panel" role="region" aria-label="帮助面板">
      <header className="help-head">
        <div>
          <p className="eyebrow">图鉴</p>
          <h2>帮助与规则速查</h2>
          <p className="muted">首月流程、资源口径与历史惯性说明；随时可切回地图继续对局。</p>
        </div>
      </header>

      <Tabs
        items={HELP_TABS}
        value={tab}
        onChange={setTab}
        label="帮助页签"
        className="help-tabs"
        tabClassName="chip-button"
      />

      {tab === 'first-month' && (
        <div className="help-section">
          <ol className="help-steps">
            {ONBOARDING_STEPS.map((step) => (
              <li key={step.id}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <button type="button" className="ghost" onClick={onRestartOnboarding}>
            重看首月引导
          </button>
        </div>
      )}

      {tab === 'rules' && (
        <dl className="help-rules">
          {RULES.map((rule) => (
            <div key={rule.term}>
              <dt>{rule.term}</dt>
              <dd>{rule.detail}</dd>
            </div>
          ))}
        </dl>
      )}

      {tab === 'inertia' && (
        <div className="help-section">
          <p className="muted">
            历史惯性决定 AI 对史实目标的偏好强度，可在 HUD 顶部随时切换，随存档保存。
          </p>
          <ul className="help-notes">
            {INERTIA_NOTES.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
