import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import type { KnowledgePointDTO } from '@accounting/contracts';
import type { ChapterGroup, KpEdge } from '../transforms';
import { KnowledgeSphere2D } from '../KnowledgeSphere2D';
import {
  detectWebGL as defaultDetectWebGL,
  isLowEndDevice,
  prefersReducedMotion,
  subscribeReducedMotion,
} from './webgl';
import styles from '../comprehensive.module.css';

/**
 * 唯一允许的 three 加载方式：进入 /subjects/comprehensive 后 React.lazy 触发动态 import，
 * 场景模块内部再 `await import('three')`。主 bundle 与首屏入口不得静态 import three。
 */
const KnowledgeSphereScene = lazy(() => import('./KnowledgeSphereScene'));

export interface Graph3DProps {
  kps: KnowledgePointDTO[];
  edges: KpEdge[];
  groups: ChapterGroup[];
  pinnedKpIds: ReadonlySet<string>;
  selectedKpId: string | null;
  onSelect: (kpId: string) => void;
  /** 用户主动切到 2D 列表（或 ?mode=list）；true 时不初始化 3D。 */
  listMode: boolean;
  /** 测试注入点：默认使用 webgl.ts 的 detectWebGL。 */
  detectWebGL?: () => boolean;
  /** 测试注入点：默认使用 webgl.ts 的 isLowEndDevice。 */
  isLowEnd?: () => boolean;
  /** 测试注入点：覆盖系统 prefers-reduced-motion。 */
  reducedMotion?: boolean;
}

type View = '3d' | '2d' | 'list';

interface BoundaryProps {
  onError: () => void;
  children: ReactNode;
}

/** 场景加载/渲染抛错（含 three import 失败）时兜底到 2D，不让整页崩。 */
class SceneErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(): void {
    this.props.onError();
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * 3D 知识球 + 自动兜底：
 * - WebGL 不可用 / 低端设备 / ?mode=list / 用户切列表 → KnowledgeSphere2D（2D 网格 + 迷你关系图）；
 * - 场景内部帧率持续低于目标（桌面 60fps / 移动 30fps）或 three 加载失败 → onDegrade → 2D；
 * - 手机球区高度 45vh（见 comprehensive.module.css 的 .sphereWrap）。
 */
export function Graph3D({
  kps,
  edges,
  groups,
  pinnedKpIds,
  selectedKpId,
  onSelect,
  listMode,
  detectWebGL,
  isLowEnd,
  reducedMotion,
}: Graph3DProps) {
  const [capable] = useState<boolean>(() => {
    try {
      const checker = detectWebGL ?? defaultDetectWebGL;
      const lowEnd = isLowEnd ?? isLowEndDevice;
      return checker() && !lowEnd();
    } catch {
      return false;
    }
  });
  const [degraded, setDegraded] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(() => {
    try {
      return prefersReducedMotion();
    } catch {
      return false;
    }
  });

  useEffect(() => subscribeReducedMotion(setSystemReducedMotion), []);

  const motionReduced = reducedMotion ?? systemReducedMotion;
  const show3D = capable && !degraded && !listMode;
  const view: View = listMode ? 'list' : show3D ? '3d' : '2d';

  const notice = listMode
    ? null
    : !capable
      ? '当前环境不支持 WebGL 或设备性能较低，已自动切换为 2D 知识星图兜底。'
      : degraded
        ? '3D 渲染帧率持续偏低（或场景加载失败），已自动降级为 2D 知识星图。'
        : null;

  return (
    <div className={styles.sphereLayout} data-testid="knowledge-sphere" data-view={view}>
      {notice ? (
        <p className={styles.notice} role="status" data-testid="sphere-notice">
          {notice}
        </p>
      ) : null}

      {show3D ? (
        <div className={styles.sphereWrap} data-testid="sphere-3d-wrap">
          <SceneErrorBoundary onError={() => setDegraded(true)}>
            <Suspense fallback={<div className={styles.sphereLoading}>3D 场景加载中…</div>}>
              <KnowledgeSphereScene
                kps={kps}
                edges={edges}
                groups={groups}
                pinnedKpIds={pinnedKpIds}
                selectedKpId={selectedKpId}
                onSelect={onSelect}
                reducedMotion={motionReduced}
                onDegrade={() => setDegraded(true)}
              />
            </Suspense>
          </SceneErrorBoundary>
        </div>
      ) : (
        <div className={`${styles.sphereWrap} ${styles.sphereWrap2d}`}>
          <KnowledgeSphere2D
            kps={kps}
            edges={edges}
            groups={groups}
            pinnedKpIds={pinnedKpIds}
            selectedKpId={selectedKpId}
            onSelect={onSelect}
            heading={listMode ? '知识星图（列表模式）' : '知识星图（2D 兜底）'}
            description={
              listMode
                ? '?mode=list：以列表 + 关系图展示全部综合素质知识点，点击任意节点查看详情。'
                : '当前以 2D 网格与关系图展示，功能与 3D 知识球一致：点击节点查看知识点详情。'
            }
          />
        </div>
      )}
    </div>
  );
}
