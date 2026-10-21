/** 宿主健康检查（P0 保留能力）：主菜单显示 C++ 宿主是否可用。 */
import { useCallback, useEffect, useState } from 'react';

export interface HostInfo {
  app: string;
  status: string;
  version: string;
}

export type HostProbe =
  { state: 'loading' } | { state: 'ok'; data: HostInfo } | { state: 'error'; message: string };

export function useHostHealth(): { probe: HostProbe; check: () => void } {
  const [probe, setProbe] = useState<HostProbe>({ state: 'loading' });

  const check = useCallback(async () => {
    setProbe({ state: 'loading' });
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as HostInfo;
      setProbe({ state: 'ok', data });
    } catch (error) {
      setProbe({
        state: 'error',
        message: error instanceof Error ? error.message : '未知错误'
      });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return { probe, check };
}
