#!/usr/bin/env node
// scripts/build-manifest.mjs
// 用法:
//   node scripts/build-manifest.mjs [--root <内容仓库目录>] [--built-at <ISO>] [--check]
// 作用（04 §4）:
//   1) 扫描内容仓库全部文件（排除 manifest.json 自身、.git、reports/、node_modules）；
//   2) 每个文件计算 sha256 与字节数，按 path 升序排序；
//   3) revision = "sha256:" + sha256( 按 path 排序后依次拼接的 "path\nsha256\n" 字符串 )；
//   4) counts = { subjects, kps, questions }；
//   5) 写 manifest.json（UTF-8、2 空格缩进）。builtAt 默认固定为 2026-12-28T10:00:00+08:00，
//      因此同一份内容重复构建得到字节级一致的文件（revision 可复现）。
//   --check: 只计算并与现有 manifest.json 比对，不写文件；不一致时退出码 1。
// 说明: revision 的拼接格式写死在 lib/content-lib.mjs 的 computeRevision 中（不再变动）。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONTENT_SCHEMA_VERSION,
  DEFAULT_BUILT_AT,
  parseArgs,
  resolveRoot,
  readJson,
  sha256Hex,
  toPosix,
  listManifestFiles,
  computeRevision,
  writeJson,
} from './lib/content-lib.mjs';

export function buildManifest(root, opts = {}) {
  const builtAt = opts.builtAt || DEFAULT_BUILT_AT;
  const files = listManifestFiles(root);
  const entries = files.map((f) => {
    const buf = fs.readFileSync(f.abs);
    return { path: f.path, sha256: sha256Hex(buf), bytes: buf.length };
  });
  // counts
  let subjects = 0;
  let kps = 0;
  let questions = 0;
  const sp = path.join(root, 'subjects.json');
  if (fs.existsSync(sp)) {
    const arr = readJson(sp);
    if (Array.isArray(arr)) subjects = arr.length;
  }
  for (const e of entries) {
    if (/^kp\/[^/]+\/[^/]+\.json$/.test(e.path)) kps++;
  }
  for (const e of entries) {
    if (/^questions\/[^/]+\/\d{4}-\d{2}\.json$/.test(e.path)) {
      const arr = readJson(path.join(root, e.path));
      if (Array.isArray(arr)) questions += arr.length;
    }
  }
  const manifest = {
    schemaVersion: CONTENT_SCHEMA_VERSION,
    revision: computeRevision(entries),
    builtAt,
    counts: { subjects, kps, questions },
    files: entries,
  };
  return manifest;
}

async function main() {
  const args = parseArgs();
  const root = resolveRoot(args);
  const manifest = buildManifest(root, { builtAt: args['built-at'] ? String(args['built-at']) : undefined });
  const outPath = path.join(root, 'manifest.json');

  if (args.check) {
    if (!fs.existsSync(outPath)) {
      console.error('✗ manifest.json 不存在，请先运行 build-manifest.mjs');
      process.exit(1);
    }
    const cur = fs.readFileSync(outPath, 'utf8');
    const next = JSON.stringify(manifest, null, 2) + '\n';
    if (cur !== next) {
      console.error(`✗ manifest.json 已过期：当前文件内容与重新计算不一致`);
      process.exit(1);
    }
    console.log(`✓ manifest.json 与内容一致 revision=${manifest.revision}`);
    return;
  }

  writeJson(outPath, manifest);
  console.log('✓ build-manifest 完成');
  console.log(`  root:        ${toPosix(root)}`);
  console.log(`  revision:    ${manifest.revision}`);
  console.log(`  builtAt:     ${manifest.builtAt}`);
  console.log(`  counts:      subjects=${manifest.counts.subjects} kps=${manifest.counts.kps} questions=${manifest.counts.questions}`);
  console.log(`  files:       ${manifest.files.length} 个（manifest.json 自身不计入）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
