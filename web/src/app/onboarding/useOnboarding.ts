/**
 * 首月引导状态（P4-11）。
 * 「看过引导」是设备级 UI 偏好，不是游戏事实，因此放 localStorage 而不写 GameState；
 * 存储不可用（隐私模式/配额满）时退化为内存态，功能不崩，只是下次进入会再显示一次。
 */
import { useCallback, useState } from 'react';
import { ONBOARDING_STEPS } from './onboardingSteps';

export const ONBOARDING_STORAGE_KEY = 'sui-end.onboarding.v1';

function readDone(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDone(done: boolean): void {
  try {
    if (done) {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
    }
  } catch {
    // 忽略：退化为内存态。
  }
}

export interface Onboarding {
  visible: boolean;
  step: number;
  total: number;
  next: () => void;
  prev: () => void;
  skip: () => void;
  restart: () => void;
}

export function useOnboarding(): Onboarding {
  const total = ONBOARDING_STEPS.length;
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(() => !readDone());

  const finish = useCallback(() => {
    writeDone(true);
    setVisible(false);
    setStep(0);
  }, []);

  // 副作用（写 localStorage / 改 visible）不放进状态更新函数：
  // StrictMode 会重复调用 updater，纯函数式更新才不会重复落盘。
  const next = useCallback(() => {
    if (step >= total - 1) {
      writeDone(true);
      setVisible(false);
      setStep(0);
      return;
    }
    setStep(step + 1);
  }, [step, total]);

  const prev = useCallback(() => {
    setStep((current) => (current > 0 ? current - 1 : 0));
  }, []);

  const restart = useCallback(() => {
    writeDone(false);
    setStep(0);
    setVisible(true);
  }, []);

  return { visible, step, total, next, prev, skip: finish, restart };
}
