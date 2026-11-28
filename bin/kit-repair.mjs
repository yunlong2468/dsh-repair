#!/usr/bin/env node
/**
 * Standalone rescue CLI — the layer that works when DSH itself will not start.
 *
 * It shares {@link ../lib/core.js} with the running plugin, so both surfaces agree
 * on what "broken" means. Nothing here imports DSH.
 *
 * Usage:
 *   node bin/kit-repair.mjs diagnose
 *   node bin/kit-repair.mjs fix-encoding
 *   node bin/kit-repair.mjs snapshot
 *   node bin/kit-repair.mjs snapshots
 *   node bin/kit-repair.mjs restore-snapshot <dir>
 *   node bin/kit-repair.mjs restore-files [file ...]
 *   node bin/kit-repair.mjs safe-mode-on | safe-mode-off
 *
 * Options: --target <dir>  --profile <dir>  --snapshots <dir>  --json
 *
 * @module @local/dsh-repair/cli
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  defaultTarget,
  diagnose,
  fixEncoding,
  listSnapshots,
  restoreFiles,
  restoreSnapshot,
  safeMode,
  snapshot,
} from '../lib/core.js';

/**
 * Read `--name value` pairs and bare positional arguments.
 *
 * @param {string[]} argv - process arguments after the script name.
 * @returns {{ command: string, rest: string[], flags: Record<string, string | true> }} the parse.
 */
function parseArgv(argv) {
  const flags = {};
  const rest = [];
  let command = '';
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value.startsWith('--')) {
      const [key, inline] = value.slice(2).split('=');
      if (inline !== undefined) {
        flags[key] = inline;
        continue;
      }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        index += 1;
        continue;
      }
      flags[key] = true;
      continue;
    }
    if (command === '') command = value;
    else rest.push(value);
  }
  return { command, rest, flags };
}

/**
 * Human-readable byte count.
 * @param {number} bytes - size.
 * @returns {string} e.g. `12.4 KB`.
 */
function size(bytes) {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const { command, rest, flags } = parseArgv(process.argv.slice(2));
const target = typeof flags.target === 'string' ? flags.target : defaultTarget();
const profile = typeof flags.profile === 'string'
  ? flags.profile
  : (process.env.DSH_PROFILE_DIR ?? '');
const snapshotRoot = typeof flags.snapshots === 'string'
  ? flags.snapshots
  : join(homedir(), '.dsh', 'kit-snapshots');
const asJson = flags.json === true;

/**
 * Print one report, or its JSON.
 * @param {any} value - result.
 * @param {(value: any) => void} human - human renderer.
 * @returns {void}
 */
function emit(value, human) {
  if (asJson) console.log(JSON.stringify(value, null, 2));
  else human(value);
}

try {
  switch (command) {
    case 'diagnose': {
      const report = diagnose(target, { syntax: true, git: true });
      emit(report, (value) => {
        console.log(`target   ${value.target}`);
        console.log(`manifest ${value.manifest.name ?? '(none)'} ${value.manifest.version ?? ''}`
          + (value.manifest.bom === null ? '' : `  ← BOM ${value.manifest.bom}`));
        if (value.git.repo === true) {
          console.log(`git      ${value.git.head} ${value.git.branch ?? ''} ${value.git.subject ?? ''}`);
          if ((value.git.dirty ?? []).length > 0) console.log(`dirty    ${value.git.dirty.join(', ')}`);
        } else {
          console.log('git      not a repository');
        }
        if (value.problems.length === 0) {
          console.log('\nOK — no problem found.');
          return;
        }
        console.log(`\n${String(value.problems.length)} problem(s):`);
        for (const problem of value.problems) console.log(`  - ${problem}`);
        console.log('\nTry: node bin/kit-repair.mjs fix-encoding   （编码类）');
        console.log('     node bin/kit-repair.mjs restore-files   （改坏的文件，回到 HEAD）');
        console.log('     node bin/kit-repair.mjs snapshot       （先做快照再动 git）');
      });
      process.exitCode = report.ok ? 0 : 1;
      break;
    }
    case 'fix-encoding': {
      const result = fixEncoding(target);
      emit(result, (value) => {
        if (value.fixed.length === 0 && value.skipped.length === 0) {
          console.log('No byte-order mark found; nothing to do.');
          return;
        }
        for (const entry of value.fixed) {
          console.log(`fixed  ${entry.file}  (${entry.bom} → utf-8, backup ${entry.backup})`);
        }
        for (const entry of value.skipped) console.log(`skip   ${entry.file}  (${entry.reason})`);
      });
      break;
    }
    case 'snapshot': {
      const result = snapshot(target, snapshotRoot);
      emit(result, (value) => {
        console.log(`snapshot ${value.path}`);
        console.log(`         ${String(value.files)} files, ${size(value.bytes)}`);
      });
      break;
    }
    case 'snapshots': {
      const result = listSnapshots(snapshotRoot);
      emit(result, (value) => {
        if (value.length === 0) {
          console.log(`No snapshots under ${snapshotRoot}`);
          return;
        }
        for (const entry of value) console.log(`${entry.at}  ${String(entry.files)} files  ${size(entry.bytes)}  ${entry.path}`);
      });
      break;
    }
    case 'restore-snapshot': {
      const path = rest[0];
      if (path === undefined) throw new Error('restore-snapshot needs a snapshot directory');
      const result = restoreSnapshot(target, path, snapshotRoot);
      emit(result, (value) => {
        console.log(`restored ${String(value.restored)} files from ${path}`);
        console.log(`pre-restore snapshot: ${value.preRestore}`);
        if (value.extra.length > 0) {
          console.log(`present only in the target (kept): ${value.extra.join(', ')}`);
        }
      });
      break;
    }
    case 'restore-files': {
      const result = restoreFiles(target, rest.length > 0 ? rest : undefined);
      emit(result, (value) => {
        if (value.error !== undefined) throw new Error(value.error);
        if (value.restored.length === 0) console.log('Nothing to restore; the tree is clean.');
        else for (const file of value.restored) console.log(`restored ${file}`);
      });
      if (result.error !== undefined) process.exitCode = 1;
      break;
    }
    case 'safe-mode-on':
    case 'safe-mode-off': {
      if (profile === '') throw new Error('no profile: pass --profile <dir> or set DSH_PROFILE_DIR');
      const enabled = command === 'safe-mode-on';
      const result = safeMode(profile, '@local/dsh-kit', enabled);
      emit(result, (value) => {
        if (value.error !== undefined) throw new Error(value.error);
        if (!value.changed) {
          console.log(`No change: @local/dsh-kit is already ${enabled ? 'selected' : 'off'} in ${profile}`);
          return;
        }
        console.log(`${enabled ? 'selected' : 'removed'} @local/dsh-kit in ${join(profile, 'package.json')}`);
        console.log(`backup   ${value.backup}`);
        console.log(`bundles  ${value.bundles.join(', ')}`);
        console.log('\n重启 DSH 后生效。');
      });
      if (result.error !== undefined) process.exitCode = 1;
      break;
    }
    default: {
      console.log(`dsh-kit-repair — 严格指令套件的兜底修复

用法:
  node bin/kit-repair.mjs diagnose            诊断（清单/编码/语法/git/客户端 bundle）
  node bin/kit-repair.mjs fix-encoding        去掉 BOM，重写为纯 UTF-8（先备份）
  node bin/kit-repair.mjs snapshot            把套件整棵树快照到 ${snapshotRoot}
  node bin/kit-repair.mjs snapshots           列出快照
  node bin/kit-repair.mjs restore-snapshot <dir>   还原快照（先自动做一次 pre-restore 快照）
  node bin/kit-repair.mjs restore-files [file ...] 用 git checkout 丢弃改动
  node bin/kit-repair.mjs safe-mode-on        从 profile 的组合包选择里移除套件（重启生效）
  node bin/kit-repair.mjs safe-mode-off       重新加入

默认 target: ${defaultTarget()}
当前 target: ${target}
当前 profile: ${profile === '' ? '(未知，可加 --profile)' : profile}`);
      if (command !== '') process.exitCode = 2;
    }
  }
} catch (error) {
  console.error(`error: ${String(error?.message ?? error)}`);
  process.exitCode = 1;
}
