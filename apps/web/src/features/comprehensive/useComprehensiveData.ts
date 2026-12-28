import { useCallback, useEffect, useState } from 'react';
import type {
  MistakesResponse,
  PinsResponse,
  QuestionStatsResponse,
  StatsToday,
  StatsWeek,
  TodayDTO,
} from '@accounting/contracts';
import type { ComprehensiveApi } from './types';

export type ResourceStatus = 'loading' | 'ready' | 'error';

export interface Resource<T> {
  status: ResourceStatus;
  data: T | null;
  error: string | null;
}

export interface ComprehensiveData {
  pins: Resource<PinsResponse>;
  statsQuestions: Resource<QuestionStatsResponse>;
  statsWeek: Resource<StatsWeek>;
  todayQueue: Resource<TodayDTO>;
  statsToday: Resource<StatsToday>;
  mistakes: Resource<MistakesResponse>;
  reload: () => void;
}

const LOADING: Resource<never> = { status: 'loading', data: null, error: null };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * 一次性并行拉取 T08 需要的 6 个真实 API：
 * getPins / getStatsQuestions / getStatsWeek / getTodayQueue / getStatsToday / getMistakes。
 * 每个数据源独立记录 loading/ready/error，互不阻塞；卸载或 reload 时丢弃过期结果。
 */
export function useComprehensiveData(api: ComprehensiveApi): ComprehensiveData {
  const [pins, setPins] = useState<Resource<PinsResponse>>(LOADING);
  const [statsQuestions, setStatsQuestions] = useState<Resource<QuestionStatsResponse>>(LOADING);
  const [statsWeek, setStatsWeek] = useState<Resource<StatsWeek>>(LOADING);
  const [todayQueue, setTodayQueue] = useState<Resource<TodayDTO>>(LOADING);
  const [statsToday, setStatsToday] = useState<Resource<StatsToday>>(LOADING);
  const [mistakes, setMistakes] = useState<Resource<MistakesResponse>>(LOADING);
  const [token, setToken] = useState(0);

  const reload = useCallback(() => {
    setToken((value) => value + 1);
  }, []);

  useEffect(() => {
    let alive = true;

    function settle<T>(
      start: () => Promise<T>,
      set: (resource: Resource<T>) => void,
    ): void {
      set(LOADING);
      let promise: Promise<T>;
      try {
        promise = start();
      } catch (err) {
        promise = Promise.reject(err);
      }
      promise.then(
        (data) => {
          if (alive) set({ status: 'ready', data, error: null });
        },
        (err: unknown) => {
          if (alive) set({ status: 'error', data: null, error: errorMessage(err) });
        },
      );
    }

    settle(() => api.getPins(), setPins);
    settle(() => api.getStatsQuestions(), setStatsQuestions);
    settle(() => api.getStatsWeek(), setStatsWeek);
    settle(() => api.getTodayQueue(), setTodayQueue);
    settle(() => api.getStatsToday(), setStatsToday);
    settle(() => api.getMistakes(), setMistakes);

    return () => {
      alive = false;
    };
  }, [api, token]);

  return { pins, statsQuestions, statsWeek, todayQueue, statsToday, mistakes, reload };
}
