import { useEffect, useRef } from 'react';
import type * as ThreeNS from 'three';
import type { KnowledgePointDTO } from '@accounting/contracts';
import type { ChapterGroup, KpEdge } from '../transforms';
import { truncate } from '../format';
import { CHAPTER_COLOR_TOKENS } from '../KnowledgeSphere2D';
import {
  CAMERA_DEFAULT_DISTANCE,
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  CLICK_MOVE_TOLERANCE,
  CLICK_TIME_TOLERANCE,
  DPI_DOWNGRADE_WINDOWS,
  FPS_DEGRADE_WINDOWS,
  FPS_FLOOR_RATIO,
  MAX_LABELS,
  SPHERE_RADIUS,
  getPixelRatioCap,
  getTargetFps,
  isMobileViewport,
} from './webgl';
import styles from '../comprehensive.module.css';

export interface KnowledgeSphereSceneProps {
  kps: KnowledgePointDTO[];
  edges: KpEdge[];
  groups: ChapterGroup[];
  pinnedKpIds: ReadonlySet<string>;
  selectedKpId: string | null;
  onSelect: (kpId: string) => void;
  /** prefers-reduced-motion 或用户选择：停止自转。 */
  reducedMotion: boolean;
  /** three 加载失败 / WebGL 初始化失败 / 持续低帧率时通知父组件切 2D 兜底。 */
  onDegrade: () => void;
}

type ThreeModule = typeof import('three');
type Camera = ThreeNS.PerspectiveCamera;
type InstancedMesh = ThreeNS.InstancedMesh<ThreeNS.BufferGeometry, ThreeNS.MeshBasicMaterial>;

const DEGRADE_MSG = 'KnowledgeSphereScene: 3D 不可用或帧率过低，已降级为 2D。';

/**
 * 3D 知识球场景（three.js）。本模块由 Graph3D 通过 React.lazy(() => import(...)) 懒加载，
 * 且 three 仅通过 `await import('three')` 在运行时按需加载——主 bundle 不得静态 import three。
 *
 * 性能与降级策略（详见汇报）：
 * - DPR：桌面 min(devicePixelRatio, 1.5)，移动 min(devicePixelRatio, 1.0)；
 * - 目标帧率：桌面 60fps、移动 30fps；每秒统计一次，低于目标 80% 记一次掉帧窗口；
 *   连续 2 个窗口 → DPR 降为 1.0；连续 4 个窗口 → onDegrade() 切 2D；
 * - 页面不可见（IntersectionObserver）或标签页隐藏（visibilitychange）时暂停 rAF；
 * - 首屏用 InstancedMesh 节点 + 透明放大的 hit 球（保证 ≥ 44px 触控命中区）+ LineSegments 边；
 * - 标签取 examWeight Top 29 + 悬停 1 个（≤ 30），DOM 绝对定位每帧投影。
 */
export default function KnowledgeSphereScene({
  kps,
  edges,
  groups,
  pinnedKpIds,
  selectedKpId,
  onSelect,
  reducedMotion,
  onDegrade,
}: KnowledgeSphereSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef({ selectedKpId, reducedMotion, onSelect, onDegrade });
  liveRef.current = { selectedKpId, reducedMotion, onSelect, onDegrade };

  useEffect(() => {
    let disposed = false;
    let teardown: (() => void) | null = null;

    const boot = async () => {
      let THREE: ThreeModule;
      try {
        THREE = await import('three');
      } catch (err) {
        console.warn(DEGRADE_MSG, err);
        if (!disposed) liveRef.current.onDegrade();
        return;
      }
      if (disposed) return;
      const container = containerRef.current;
      const labelLayer = labelLayerRef.current;
      if (!container || !labelLayer) return;
      try {
        teardown = initScene(THREE, container, labelLayer, {
          kps,
          edges,
          groups,
          pinnedKpIds,
          liveRef,
        });
      } catch (err) {
        console.warn(DEGRADE_MSG, err);
        if (!disposed) liveRef.current.onDegrade();
        return;
      }
      if (disposed) {
        teardown();
        teardown = null;
      }
    };

    void boot();

    return () => {
      disposed = true;
      if (teardown) {
        teardown();
        teardown = null;
      }
    };
  }, [kps, edges, groups, pinnedKpIds]);

  return (
    <div className={styles.sphereCanvasHost} data-testid="sphere-3d">
      <div ref={containerRef} className={styles.sphereCanvasWrap} />
      <div ref={labelLayerRef} className={styles.sphereLabels} aria-hidden="true" />
      <p className={styles.sphereHint}>拖拽旋转 · 滚轮 / 双指缩放 · 点击节点看详情</p>
    </div>
  );
}

interface SceneLive {
  current: {
    selectedKpId: string | null;
    reducedMotion: boolean;
    onSelect: (kpId: string) => void;
    onDegrade: () => void;
  };
}

interface InitOptions {
  kps: KnowledgePointDTO[];
  edges: KpEdge[];
  groups: ChapterGroup[];
  pinnedKpIds: ReadonlySet<string>;
  liveRef: SceneLive;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 读 tokens.css 的语义色变量；未加载（如测试环境）时退回 three 的内置命名色。 */
function makeColor(THREE: ThreeModule, token: string, fallbackName: string): ThreeNS.Color {
  const color = new THREE.Color();
  if (typeof window !== 'undefined') {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    if (raw) {
      try {
        color.set(raw);
        return color;
      } catch {
        /* fall through */
      }
    }
  }
  color.set(fallbackName);
  return color;
}

function initScene(
  THREE: ThreeModule,
  container: HTMLDivElement,
  labelLayer: HTMLDivElement,
  { kps, edges, groups, pinnedKpIds, liveRef }: InitOptions,
): () => void {
  const mobile = isMobileViewport();
  const renderer = new THREE.WebGLRenderer({
    antialias: !mobile,
    alpha: true,
    powerPreference: 'high-performance',
  });
  const canvas = renderer.domElement;
  canvas.className = styles.sphereCanvas;
  canvas.setAttribute('data-testid', 'sphere-canvas');
  canvas.style.touchAction = 'none';

  const dprCap = getPixelRatioCap(mobile);
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  let currentDpr = Math.max(1, Math.min(rawDpr, dprCap));
  renderer.setPixelRatio(currentDpr);
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 50);
  camera.position.set(0, 0, CAMERA_DEFAULT_DISTANCE);
  const group = new THREE.Group();
  scene.add(group);

  /* ---------- 颜色（来自 tokens） ---------- */
  const chapterColorList = CHAPTER_COLOR_TOKENS.map((token, index) =>
    makeColor(THREE, token, ['steelblue', 'seagreen', 'darkgoldenrod', 'indianred', 'slateblue', 'gray'][index] ?? 'gray'),
  );
  const accentColor = makeColor(THREE, '--c-accent', 'steelblue');
  const borderColor = makeColor(THREE, '--c-border', 'gray');
  const whiteColor = new THREE.Color('white');

  const chapterIndex = new Map(groups.map((group, index) => [group.chapterId, index]));
  const indexById = new Map(kps.map((kp, index) => [kp.id, index]));
  const count = kps.length;

  /* ---------- 节点位置：Fibonacci 球面（确定性，无随机） ---------- */
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const positions: ThreeNS.Vector3[] = kps.map((_, index) => {
    const y = count <= 1 ? 0 : 1 - (index / (count - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * index;
    return new THREE.Vector3(Math.cos(theta) * radiusAtY, y, Math.sin(theta) * radiusAtY).multiplyScalar(
      SPHERE_RADIUS,
    );
  });

  /* ---------- 节点网格（InstancedMesh） ---------- */
  const nodeGeometry = new THREE.SphereGeometry(1, 12, 10);
  const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const nodes: InstancedMesh = new THREE.InstancedMesh(nodeGeometry, nodeMaterial, count);
  nodes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const hitGeometry = new THREE.SphereGeometry(1, 8, 6);
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const hitMesh: InstancedMesh = new THREE.InstancedMesh(hitGeometry, hitMaterial, count);

  const dummy = new THREE.Object3D();
  const baseScales: number[] = new Array<number>(count);
  const baseColors: ThreeNS.Color[] = new Array<ThreeNS.Color>(count);
  const hitScaleMin = mobile ? 0.22 : 0.17; // 约 ≥ 44px 命中直径（视口高度 45vh 时按 0.22 兜底）

  for (let i = 0; i < count; i++) {
    const kp = kps[i];
    const pinned = pinnedKpIds.has(kp.id);
    baseScales[i] = 0.055 + 0.07 * kp.examWeight + (pinned ? 0.02 : 0);
    baseColors[i] = pinned
      ? accentColor.clone()
      : (chapterColorList[(chapterIndex.get(kp.chapterId) ?? 0) % chapterColorList.length] ?? accentColor).clone();

    dummy.position.copy(positions[i]);
    dummy.scale.setScalar(baseScales[i]);
    dummy.updateMatrix();
    nodes.setMatrixAt(i, dummy.matrix);
    nodes.setColorAt(i, baseColors[i]);

    dummy.scale.setScalar(Math.max(hitScaleMin, baseScales[i] * 2.6));
    dummy.updateMatrix();
    hitMesh.setMatrixAt(i, dummy.matrix);
  }
  nodes.instanceMatrix.needsUpdate = true;
  if (nodes.instanceColor) nodes.instanceColor.needsUpdate = true;
  hitMesh.instanceMatrix.needsUpdate = true;
  hitMesh.computeBoundingSphere();
  group.add(hitMesh);
  group.add(nodes);

  /* ---------- 边 ---------- */
  const edgePositions: number[] = [];
  for (const edge of edges) {
    const a = indexById.get(edge.from);
    const b = indexById.get(edge.to);
    if (a === undefined || b === undefined) continue;
    const pa = positions[a];
    const pb = positions[b];
    edgePositions.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
  }
  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  const edgeMaterial = new THREE.LineBasicMaterial({ color: borderColor, transparent: true, opacity: 0.55 });
  const edgeLines = new THREE.LineSegments(edgeGeometry, edgeMaterial);
  group.add(edgeLines);

  /* ---------- 外圈线框（低透明度球壳，帮助感知旋转） ---------- */
  const haloGeometry = new THREE.SphereGeometry(SPHERE_RADIUS * 1.02, 24, 16);
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: borderColor,
    wireframe: true,
    transparent: true,
    opacity: 0.12,
  });
  const halo = new THREE.Mesh(haloGeometry, haloMaterial);
  group.add(halo);

  /* ---------- 标签（≤ 30） ---------- */
  const ranked = kps
    .map((kp, index) => ({ index, weight: kp.examWeight, pinned: pinnedKpIds.has(kp.id) }))
    .sort((a, b) => b.weight - a.weight || Number(b.pinned) - Number(a.pinned) || a.index - b.index)
    .slice(0, MAX_LABELS);
  const labelIndices = ranked.map((entry) => entry.index);
  const labelSet = new Set(labelIndices);
  const labelEls = new Map<number, HTMLSpanElement>();
  for (const index of labelIndices) {
    const el = document.createElement('span');
    el.className = `${styles.sphereLabel}${pinnedKpIds.has(kps[index].id) ? ` ${styles.sphereLabelPinned}` : ''}`;
    el.textContent = truncate(kps[index].title, 10);
    labelLayer.appendChild(el);
    labelEls.set(index, el);
  }
  let hoverLabelEl: HTMLSpanElement | null = null;

  /* ---------- 状态 ---------- */
  let rotY = 0;
  let rotX = 0.12;
  let camDist = CAMERA_DEFAULT_DISTANCE;
  let hoverIndex = -1;
  let selectedIndex = -1;
  let dragging = false;
  let destroyed = false;
  let rafId = 0;

  const pointers = new Map<number, { x: number; y: number }>();
  let downInfo: { id: number; x: number; y: number; t: number } | null = null;
  let prevPinchDist = 0;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tmpColor = new THREE.Color();
  const tmpVec = new THREE.Vector3();

  const applyHighlight = () => {
    for (let i = 0; i < count; i++) {
      const isHover = i === hoverIndex;
      const isSelected = i === selectedIndex;
      let scale = baseScales[i];
      if (isHover) scale *= 1.3;
      if (isSelected) scale *= 1.35;
      dummy.position.copy(positions[i]);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      nodes.setMatrixAt(i, dummy.matrix);
      tmpColor.copy(baseColors[i]);
      if (isHover) tmpColor.lerp(whiteColor, 0.45);
      else if (isSelected) tmpColor.lerp(whiteColor, 0.3);
      nodes.setColorAt(i, tmpColor);
    }
    nodes.instanceMatrix.needsUpdate = true;
    if (nodes.instanceColor) nodes.instanceColor.needsUpdate = true;
  };

  const syncSelection = () => {
    const id = liveRef.current.selectedKpId;
    const next = id ? (indexById.get(id) ?? -1) : -1;
    if (next !== selectedIndex) {
      selectedIndex = next;
      applyHighlight();
    }
  };

  const setHover = (next: number) => {
    if (next === hoverIndex) return;
    hoverIndex = next;
    if (hoverLabelEl) {
      hoverLabelEl.remove();
      hoverLabelEl = null;
    }
    if (hoverIndex >= 0 && !labelSet.has(hoverIndex)) {
      hoverLabelEl = document.createElement('span');
      hoverLabelEl.className = `${styles.sphereLabel} ${styles.sphereLabelActive}`;
      hoverLabelEl.textContent = truncate(kps[hoverIndex].title, 10);
      labelLayer.appendChild(hoverLabelEl);
    }
    canvas.style.cursor = hoverIndex >= 0 ? 'pointer' : dragging ? 'grabbing' : 'grab';
    applyHighlight();
  };

  const hitAt = (clientX: number, clientY: number): number => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    group.updateMatrixWorld(true);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(hitMesh, false);
    const hit = hits[0];
    if (!hit || hit.instanceId === undefined) return -1;
    return hit.instanceId;
  };

  const setCamDist = (next: number) => {
    camDist = clamp(next, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
    camera.position.z = camDist;
  };

  /* ---------- 尺寸 ---------- */
  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  const resizeObserver =
    typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  resizeObserver?.observe(container);
  if (!resizeObserver) window.addEventListener('resize', resize);

  /* ---------- 指针交互 ---------- */
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* 某些环境不支持 pointer capture */
    }
    if (pointers.size === 1) {
      downInfo = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now() };
      dragging = true;
      canvas.style.cursor = 'grabbing';
      setHover(-1);
    } else {
      downInfo = null;
      dragging = false;
      prevPinchDist = 0;
    }
  };

  const pinchDistance = (): number => {
    const list = [...pointers.values()];
    if (list.length < 2) return 0;
    return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
  };

  const onPointerMove = (event: PointerEvent) => {
    const prev = pointers.get(event.pointerId);
    if (prev) {
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size >= 2) {
        const dist = pinchDistance();
        if (prevPinchDist > 0 && dist > 0) setCamDist(camDist * (prevPinchDist / dist));
        prevPinchDist = dist;
        return;
      }
      if (dragging) {
        rotY += dx * 0.006;
        rotX = clamp(rotX + dy * 0.006, -1.25, 1.25);
        return;
      }
    }
    if (!dragging) {
      setHover(hitAt(event.clientX, event.clientY));
    }
  };

  const endPointer = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    prevPinchDist = 0;
    if (pointers.size === 0) {
      const wasDragging = dragging;
      dragging = false;
      canvas.style.cursor = hoverIndex >= 0 ? 'pointer' : 'grab';
      const info = downInfo;
      downInfo = null;
      if (wasDragging && info && info.id === event.pointerId && event.type === 'pointerup') {
        const moved = Math.hypot(event.clientX - info.x, event.clientY - info.y);
        const elapsed = performance.now() - info.t;
        if (moved <= CLICK_MOVE_TOLERANCE && elapsed <= CLICK_TIME_TOLERANCE) {
          const hit = hitAt(event.clientX, event.clientY);
          if (hit >= 0) liveRef.current.onSelect(kps[hit].id);
        }
      }
    }
  };

  const onPointerLeave = () => {
    if (!dragging) setHover(-1);
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    setCamDist(camDist * (event.deltaY > 0 ? 1.08 : 0.92));
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  /* ---------- 可见性：不可见时暂停 rAF ---------- */
  let inViewport = true;
  let docVisible = typeof document === 'undefined' ? true : !document.hidden;
  let intersectionObserver: IntersectionObserver | null = null;
  if (typeof IntersectionObserver === 'function') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) inViewport = entry.isIntersecting;
        kick();
      },
      { threshold: 0.05 },
    );
    intersectionObserver.observe(container);
  }
  const onVisibilityChange = () => {
    docVisible = !document.hidden;
    kick();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  /* ---------- 帧循环 + 帧率降级 ---------- */
  const targetFps = getTargetFps(mobile);
  const floorFps = targetFps * FPS_FLOOR_RATIO;
  let windowStart = 0;
  let framesInWindow = 0;
  let lowWindows = 0;
  let lastFrameTime = 0;

  const shouldRun = () => !destroyed && inViewport && docVisible;

  const updateLabels = (width: number, height: number) => {
    for (const [index, el] of labelEls) {
      tmpVec.copy(positions[index]).applyMatrix4(group.matrixWorld).project(camera);
      if (tmpVec.z > 1 || tmpVec.z < -1) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      const x = (tmpVec.x * 0.5 + 0.5) * width;
      const y = (-tmpVec.y * 0.5 + 0.5) * height;
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    if (hoverLabelEl && hoverIndex >= 0) {
      tmpVec.copy(positions[hoverIndex]).applyMatrix4(group.matrixWorld).project(camera);
      const x = (tmpVec.x * 0.5 + 0.5) * width;
      const y = (-tmpVec.y * 0.5 + 0.5) * height;
      hoverLabelEl.style.display = tmpVec.z > 1 || tmpVec.z < -1 ? 'none' : '';
      hoverLabelEl.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  };

  /** 返回 false 表示本帧后停止循环（已降级或销毁）。 */
  const frame = (now: number): boolean => {
    if (destroyed) return false;
    if (windowStart === 0) {
      windowStart = now;
      lastFrameTime = now;
    }
    const deltaMs = Math.min(100, now - lastFrameTime);
    lastFrameTime = now;
    framesInWindow += 1;

    const moving = !liveRef.current.reducedMotion && hoverIndex < 0 && !dragging;
    if (moving) rotY += deltaMs * 0.00022;
    group.rotation.set(rotX, rotY, 0);

    syncSelection();
    group.updateMatrixWorld(true);
    renderer.render(scene, camera);
    updateLabels(container.clientWidth, container.clientHeight);

    const elapsed = now - windowStart;
    if (elapsed >= 1000) {
      const fps = (framesInWindow * 1000) / elapsed;
      framesInWindow = 0;
      windowStart = now;
      if (fps < floorFps) {
        lowWindows += 1;
        if (lowWindows >= DPI_DOWNGRADE_WINDOWS && currentDpr > 1) {
          currentDpr = 1;
          renderer.setPixelRatio(1);
          resize();
        }
        if (lowWindows >= FPS_DEGRADE_WINDOWS) {
          liveRef.current.onDegrade();
          return false;
        }
      } else {
        lowWindows = 0;
      }
    }
    return true;
  };

  const loop = (now: number) => {
    rafId = 0;
    if (!shouldRun()) return;
    const keepGoing = frame(now);
    if (keepGoing && shouldRun()) rafId = requestAnimationFrame(loop);
  };

  function kick() {
    if (rafId === 0 && shouldRun()) rafId = requestAnimationFrame(loop);
  }

  applyHighlight();
  group.rotation.set(rotX, rotY, 0);
  group.updateMatrixWorld(true);
  // 先同步渲染一帧，避免懒加载完成后的空白闪烁
  renderer.render(scene, camera);
  updateLabels(container.clientWidth, container.clientHeight);
  kick();

  /* ---------- 清理 ---------- */
  return () => {
    if (destroyed) return;
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    intersectionObserver?.disconnect();
    resizeObserver?.disconnect();
    if (!resizeObserver) window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', endPointer);
    canvas.removeEventListener('pointercancel', endPointer);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('wheel', onWheel);
    labelLayer.replaceChildren();
    scene.clear();
    nodeGeometry.dispose();
    nodeMaterial.dispose();
    nodes.dispose();
    hitGeometry.dispose();
    hitMaterial.dispose();
    hitMesh.dispose();
    edgeGeometry.dispose();
    edgeMaterial.dispose();
    haloGeometry.dispose();
    haloMaterial.dispose();
    renderer.dispose();
    try {
      renderer.forceContextLoss();
    } catch {
      /* 某些实现不支持 forceContextLoss */
    }
    if (canvas.parentNode === container) container.removeChild(canvas);
  };
}
