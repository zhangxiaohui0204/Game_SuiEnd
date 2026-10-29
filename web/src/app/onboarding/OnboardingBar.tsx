/**
 * 首月引导条（P4-11）：不遮挡地图、不阻断操作的横条。
 * 纯鼠标可走完：跳过 / 上一步 / 下一步（末步「开始游戏」）。
 */
import { ONBOARDING_STEPS } from './onboardingSteps';
import type { Onboarding } from './useOnboarding';

interface OnboardingBarProps {
  onboarding: Onboarding;
}

export default function OnboardingBar({ onboarding }: OnboardingBarProps) {
  const current = ONBOARDING_STEPS[onboarding.step];
  const last = onboarding.step >= ONBOARDING_STEPS.length - 1;

  return (
    <div className="onboarding-bar" role="status" aria-label="首月引导">
      <div className="onboarding-copy">
        <p className="onboarding-step">
          第 {onboarding.step + 1} / {onboarding.total} 步 · {current.title}
        </p>
        <p className="onboarding-body">{current.body}</p>
      </div>
      <div className="onboarding-actions">
        <button type="button" className="ghost" onClick={onboarding.skip}>
          跳过
        </button>
        <button
          type="button"
          className="ghost"
          onClick={onboarding.prev}
          disabled={onboarding.step === 0}
          title={onboarding.step === 0 ? '已经是第一步' : '回到上一步'}
        >
          上一步
        </button>
        <button type="button" className="primary" onClick={onboarding.next}>
          {last ? '开始游戏' : '下一步'}
        </button>
      </div>
    </div>
  );
}
