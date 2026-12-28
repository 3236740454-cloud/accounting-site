import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 3D 知识球的懒加载守卫（静态断言 + 一次运行时动态导入）。
 *
 * 约束（docs/05-前端与UI契约.md §6）：
 * - three 不得被主 bundle 静态 import；本目录内唯一的 three 值导入点是
 *   graph3d/KnowledgeSphereScene.tsx，且必须通过 `await import('three')` 动态加载；
 * - 场景模块 KnowledgeSphereScene 只能由 Graph3D.tsx 通过 React.lazy + import() 引用，
 *   本目录任何文件都不得静态 `from './KnowledgeSphereScene'`。
 */

const here = dirname(fileURLToPath(import.meta.url));
const featureRoot = join(here, '..');
const COMPREHENSIVE_PAGE = join(featureRoot, 'ComprehensivePage.tsx');
const INDEX_FILE = join(featureRoot, 'index.ts');

function read(absolutePath: string): string {
  return readFileSync(absolutePath, 'utf8');
}

/** 去掉块注释与行注释（不处理字符串字面量内的 //，本目录源码里用不到这种写法）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 递归列出 features/comprehensive 下所有 .ts/.tsx 源码（排除 __tests__ 与 node_modules）。 */
function listSourceFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.d\.ts$/.test(entry)) {
      result.push(full);
    }
  }
  return result;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

function rel(path: string): string {
  return toPosix(relative(featureRoot, path));
}

const sourceFiles = listSourceFiles(featureRoot);
const isSceneFile = (path: string) => toPosix(path).endsWith('graph3d/KnowledgeSphereScene.tsx');

describe('3D 知识球：three 只在场景模块内动态加载', () => {
  it('本目录源码里没有对 three 的静态值导入（import type 除外）', () => {
    const violations: string[] = [];
    for (const file of sourceFiles) {
      const source = stripComments(read(file));
      const staticThree = /^\s*import\s+(?!type\b)[^;]*?from\s+['"]three['"]/gm;
      if (staticThree.test(source)) violations.push(`${rel(file)}: static value import from 'three'`);
      if (/\b(?:import|require)\s*\(\s*['"]three['"]\s*\)/.test(source) && !isSceneFile(file)) {
        violations.push(`${rel(file)}: dynamic three import outside the scene module`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('只有 KnowledgeSphereScene.tsx 引用 three，且通过 await import(\'three\') 动态加载', () => {
    const sceneSource = stripComments(read(join(featureRoot, 'graph3d/KnowledgeSphereScene.tsx')));
    // 允许的静态引用只有 `import type ... from 'three'`
    const staticImports = sceneSource.match(/^\s*import\s+[^;]*?from\s+['"]three['"]/gm) ?? [];
    expect(staticImports.length).toBeGreaterThan(0);
    for (const statement of staticImports) {
      expect(statement).toMatch(/^\s*import\s+type\b/);
    }
    // 运行时动态加载：await import('three') 位于场景模块的 boot() 内
    expect(sceneSource).toMatch(/await\s+import\(\s*['"]three['"]\s*\)/);
    // 其它任何源码文件都不得出现 three 的模块说明符
    const others = sourceFiles
      .filter((file) => !isSceneFile(file))
      .filter((file) => /['"]three['"]/.test(stripComments(read(file))));
    expect(others.map(rel)).toEqual([]);
  });

  it('Graph3D.tsx 用 React.lazy(() => import(\'./KnowledgeSphereScene\')) 懒加载场景并包在 Suspense 里', () => {
    const graphSource = stripComments(read(join(featureRoot, 'graph3d/Graph3D.tsx')));
    expect(graphSource).toMatch(/lazy\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/KnowledgeSphereScene['"]\s*\)\s*\)/);
    expect(graphSource).toMatch(/<Suspense\b/);
    expect(graphSource).toMatch(/<KnowledgeSphereScene\b/);
    // 场景模块只允许被 Graph3D.tsx 动态引用：本目录不存在任何静态 `from '...KnowledgeSphereScene'`
    const staticSceneImports: string[] = [];
    for (const file of sourceFiles) {
      const source = stripComments(read(file));
      if (/^\s*import\s+[^;]*?from\s+['"][^'"]*KnowledgeSphereScene['"]/m.test(source)) {
        staticSceneImports.push(rel(file));
      }
    }
    expect(staticSceneImports).toEqual([]);
    const dynamicSceneImports = sourceFiles.filter((file) =>
      /import\(\s*['"][^'"]*KnowledgeSphereScene['"]\s*\)/.test(stripComments(read(file))),
    );
    expect(dynamicSceneImports.map(rel)).toEqual(['graph3d/Graph3D.tsx']);
  });

  it('入口（index.ts / ComprehensivePage.tsx）不静态引用 three 或场景模块', () => {
    for (const file of [INDEX_FILE, COMPREHENSIVE_PAGE]) {
      const source = stripComments(read(file));
      expect(source, rel(file)).not.toMatch(/['"]three['"]/);
      expect(source, rel(file)).not.toMatch(/KnowledgeSphereScene/);
    }
  });

  it('运行时：场景模块可被动态 import() 加载，默认导出是组件函数（jsdom 下初始化 WebGL 之前不会失败）', async () => {
    const mod = await import('../graph3d/KnowledgeSphereScene');
    expect(typeof mod.default).toBe('function');
  });
});
