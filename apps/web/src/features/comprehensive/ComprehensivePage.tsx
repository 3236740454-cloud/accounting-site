import { useCallback } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api as realApi } from '../../lib/api';
import { useContent } from '../../lib/content';
import { ComprehensiveShell } from './ComprehensiveShell';
import { mockApi, mockContentState } from './mock';
import { isComprehensiveTabId, type ComprehensiveTabId } from './tabs';

export interface ComprehensivePageProps {
  /** 'mock' 等价于 URL ?mock=1：用本地 mock 种子渲染，便于无后端/无内容时预览与验收。默认 'live'。 */
  mode?: 'live' | 'mock';
}

function readTab(searchParams: URLSearchParams, hash: string): ComprehensiveTabId {
  const fromQuery = searchParams.get('tab');
  if (isComprehensiveTabId(fromQuery)) return fromQuery;
  const hashValue = hash.startsWith('#') ? hash.slice(1) : hash;
  if (isComprehensiveTabId(hashValue)) return hashValue;
  return 'overview';
}

/**
 * 综合素质（/subjects/comprehensive）：
 * - ?tab=<id>（或 #<id>）决定初始 tab；?mode=list 强制 2D 列表（3D 场景不会加载）；
 * - ?mock=1（或 mode="mock"）用 mock 种子渲染，不调用真实接口；
 * - live 模式下 content 来自 useContent()，接口来自 lib/api.ts 的 api。
 */
export function ComprehensivePage({ mode = 'live' }: ComprehensivePageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const isMock = mode === 'mock' || searchParams.get('mock') === '1';
  const listMode = searchParams.get('mode') === 'list';
  const tab = readTab(searchParams, location.hash);

  const handleTabChange = useCallback(
    (next: ComprehensiveTabId) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set('tab', next);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleListModeChange = useCallback(
    (next: boolean) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next) params.set('mode', 'list');
          else params.delete('mode');
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  if (isMock) {
    return (
      <ComprehensiveShell
        content={mockContentState}
        api={mockApi}
        initialTab={tab}
        forceList={listMode}
        isMock
        onTabChange={handleTabChange}
        onListModeChange={handleListModeChange}
      />
    );
  }
  return (
    <LiveComprehensivePage
      tab={tab}
      listMode={listMode}
      onTabChange={handleTabChange}
      onListModeChange={handleListModeChange}
    />
  );
}

function LiveComprehensivePage({
  tab,
  listMode,
  onTabChange,
  onListModeChange,
}: {
  tab: ComprehensiveTabId;
  listMode: boolean;
  onTabChange: (tab: ComprehensiveTabId) => void;
  onListModeChange: (listMode: boolean) => void;
}) {
  const content = useContent();
  return (
    <ComprehensiveShell
      content={content}
      api={realApi}
      initialTab={tab}
      forceList={listMode}
      onTabChange={onTabChange}
      onListModeChange={onListModeChange}
    />
  );
}

export default ComprehensivePage;
