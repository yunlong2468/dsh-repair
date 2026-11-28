/**
 * The rescue core: diagnose and repair one plugin package on disk.
 *
 * Nothing in this module imports DSH: the whole point of the repair bundle is that
 * it still works when the package it repairs cannot load. Every function takes an
 * explicit path and returns plain data, so the same code runs from three places —
 * the host plugin's HTTP route, the standalone CLI, and the test suite.
 *
 * The three failures this was written for, in the order they actually happened:
 *
 *   1. a manifest written as UTF-8 **with a BOM** — DSH reads manifests with
 *      `JSON.parse(readFileSync(path, 'utf8'))`, which throws on a leading U+FEFF,
 *      so the package's client bundle drops out of the boot graph and its plugin
 *      page entry errors;
 *   2. a source file that no longer parses — the row fails to mount;
 *   3. a commit that broke the behaviour — nothing on disk is malformed, and the
 *      only repair is to go back to a known-good revision.
 *
 * @module @local/dsh-repair/core
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Directories that never belong to a repair: dependencies, history, noise. */
export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.plugin-manager']);

/** Files that are runtime noise rather than package content. */
const SKIP_FILES = new Set(['debug.log']);

/** Marker for the sibling package this bundle was built to rescue. */
const SIBLING = 'dsh-kit';

/**
 * Default repair target: the sibling `dsh-kit` checkout beside this package.
 *
 * @returns {string} absolute directory.
 */
export function defaultTarget() {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(dirname(here), '..', SIBLING);
}

/**
 * Which byte-order mark a buffer starts with.
 *
 * @param {Buffer} bytes - file bytes.
 * @returns {'utf8' | 'utf16le' | 'utf16be' | null} the mark, if any.
 */
export function bomOf(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf8';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf16le';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf16be';
  return null;
}

/**
 * Decode bytes that may carry a BOM, dropping the mark itself.
 *
 * @param {Buffer} bytes - file bytes.
 * @param {'utf8' | 'utf16le' | 'utf16be' | null} bom - mark reported by {@link bomOf}.
 * @returns {string} the text without the mark.
 */
export function decodeWithoutBom(bytes, bom) {
  if (bom === 'utf16le') return bytes.subarray(2).toString('utf16le');
  if (bom === 'utf16be') {
    const body = bytes.subarray(2);
    const swapped = Buffer.alloc(body.length - (body.length % 2));
    for (let index = 0; index + 1 < body.length; index += 2) {
      swapped[index] = body[index + 1];
      swapped[index + 1] = body[index];
    }
    return swapped.toString('utf16le');
  }
  if (bom === 'utf8') return bytes.subarray(3).toString('utf8');
  return bytes.toString('utf8');
}

/**
 * Read one file as text, reporting its BOM and whether it parses as JSON.
 *
 * @param {string} file - absolute path.
 * @returns {{ file: string, exists: boolean, bytes: number, bom: string | null, text: string, value?: any, problem?: string }} the reading.
 */
export function readJsonFile(file) {
  if (!existsSync(file)) return { file, exists: false, bytes: 0, bom: null, text: '', problem: 'missing' };
  const raw = readFileSync(file);
  const bom = bomOf(raw);
  const text = decodeWithoutBom(raw, bom);
  try {
    return { file, exists: true, bytes: raw.length, bom, text, value: JSON.parse(text) };
  } catch (error) {
    return { file, exists: true, bytes: raw.length, bom, text, problem: `invalid-json: ${messageOf(error)}` };
  }
}

/**
 * Every file under `dir` matching `accept`, skipping dependencies and history.
 *
 * @param {string} dir - root directory.
 * @param {(file: string) => boolean} accept - name filter.
 * @param {string[]} [found] - accumulator.
 * @returns {string[]} matching absolute paths.
 */
/**
 * Report a path relative to the package with forward slashes.
 * @param {string} base - package directory.
 * @param {string} file - absolute path.
 * @returns {string} relative path.
 */
export function relativePath(base, file) {
  return file.slice(base.length + 1).replace(/\\/g, '/');
}

/**
 * Every file under `dir` matching `accept`, skipping dependencies and history.
 *
 * @param {string} dir - root directory.
 * @param {(file: string) => boolean} accept - name filter.
 * @param {string[]} [found] - accumulator.
 * @returns {string[]} matching absolute paths.
 */
export function walkFiles(dir, accept, found = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkFiles(path, accept, found);
      continue;
    }
    if (!entry.isFile() || SKIP_FILES.has(entry.name)) continue;
    if (accept(entry.name)) found.push(path);
  }
  return found;
}

/**
 * Run one command and capture its exit status and streams.
 *
 * @param {string} command - executable.
 * @param {string[]} args - arguments.
 * @param {object} [options] - `cwd`, `env`, `timeout`.
 * @returns {{ ok: boolean, status: number | null, stdout: string, stderr: string, error?: string }} the run.
 */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    timeout: options.timeout ?? 30000,
    windowsHide: true,
  });
  if (result.error !== undefined) {
    return { ok: false, status: null, stdout: '', stderr: '', error: messageOf(result.error) };
  }
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
}

/**
 * Error text without the stack.
 * @param {unknown} error - a thrown value.
 * @returns {string} one line.
 */
function messageOf(error) {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0];
}

/**
 * Parse-check one module the way the loader would have to.
 *
 * `--check` is the only honest check available in-process: importing the module
 * would run it, and a regex cannot tell a broken file from a valid one.
 *
 * @param {string} file - absolute path to a `.js`/`.mjs` file.
 * @param {string} [executable] - node or the Electron binary; defaults to this process.
 * @returns {{ file: string, ok: boolean, error?: string }} the verdict.
 */
export function checkSyntax(file, executable = process.execPath) {
  // `ELECTRON_RUN_AS_NODE` makes the Desktop binary behave like node; harmless in node.
  const result = run(executable, ['--check', file], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 20000,
  });
  if (result.error !== undefined) return { file, ok: false, error: result.error };
  if (result.ok) return { file, ok: true };
  const line = (result.stderr || '').split('\n').find((text) => text.trim() !== '');
  return { file, ok: false, error: line === undefined ? `exit ${String(result.status)}` : line.trim() };
}

/**
 * Read one bundle's git state.
 *
 * @param {string} target - package directory.
 * @returns {{ repo: boolean, head?: string, branch?: string, subject?: string, dirty?: string[], error?: string }} the state.
 */
export function gitState(target) {
  const head = run('git', ['-C', target, 'rev-parse', '--short', 'HEAD']);
  if (!head.ok) return { repo: false, error: head.error ?? head.stderr.trim() };
  const branch = run('git', ['-C', target, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const subject = run('git', ['-C', target, 'log', '-1', '--format=%s']);
  const status = run('git', ['-C', target, 'status', '--porcelain']);
  const dirty = status.ok
    ? status.stdout.split('\n').map((line) => line.slice(3).trim()).filter((line) => line !== '')
    : [];
  return {
    repo: true,
    head: head.stdout.trim(),
    branch: branch.ok ? branch.stdout.trim() : '',
    subject: subject.ok ? subject.stdout.trim() : '',
    dirty,
  };
}

/**
 * Resolve a package's `./client` export target relative to its manifest.
 *
 * @param {any} manifest - parsed `package.json`.
 * @returns {string | undefined} the declared path, when the package ships a client half.
 */
export function clientExportOf(manifest) {
  const exported = manifest?.exports?.['./client'];
  if (exported === undefined) return undefined;
  if (typeof exported === 'string') return exported;
  if (typeof exported === 'object' && exported !== null) {
    const value = exported.default ?? Object.values(exported)[0];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/**
 * Diagnose one package directory.
 *
 * Reports only what is wrong plus the facts a person needs to decide: the git
 * revision, whether the tree is dirty, which files carry a BOM, which do not parse.
 *
 * @param {string} target - package directory.
 * @param {{ syntax?: boolean, git?: boolean, drop?: string[] }} [options] - which checks to run.
 * @returns {any} the report.
 */
export function diagnose(target, options = {}) {
  const problems = [];
  const manifest = readJsonFile(join(target, 'package.json'));
  const report = {
    target,
    ok: false,
    problems,
    manifest: {
      exists: manifest.exists,
      bom: manifest.bom,
      bytes: manifest.bytes,
      problem: manifest.problem,
      name: manifest.value?.name,
      version: manifest.value?.version,
      bundlePatch: manifest.value?.dsh?.bundle?.patch,
      client: manifest.value?.dsh?.client,
    },
    json: [],
    syntax: [],
    client: {},
    patch: {},
    git: {},
  };

  if (!manifest.exists) problems.push('manifest-missing');
  else if (manifest.bom !== null) problems.push(`manifest-bom:${manifest.bom}`);
  else if (manifest.problem !== undefined) problems.push(manifest.problem);
  else {
    if (typeof report.manifest.name !== 'string') problems.push('manifest-name-missing');
    if (typeof report.manifest.version !== 'string') problems.push('manifest-version-missing');
    if (typeof report.manifest.bundlePatch !== 'string') problems.push('manifest-no-bundle-patch');
  }

  // Every JSON the package ships, not just the manifest: a broken locale file takes
  // its own row down and reads as "the plugin did nothing". The manifest is already
  // reported above, so it is skipped here instead of counted twice.
  for (const file of walkFiles(target, (name) => name.endsWith('.json'))) {
    if (file === join(target, 'package.json')) continue;
    const reading = readJsonFile(file);
    if (reading.bom !== null || reading.problem !== undefined) {
      report.json.push({ file, bom: reading.bom, problem: reading.problem });
      problems.push(`${reading.bom === null ? 'invalid-json' : `bom:${reading.bom}`}: ${relativePath(target, file)}`);
    }
  }

  if (options.syntax !== false) {
    const modules = walkFiles(target, (name) => /\.(js|mjs|cjs)$/.test(name));
    for (const file of modules) {
      const verdict = checkSyntax(file);
      if (!verdict.ok) {
        report.syntax.push(verdict);
        problems.push(`syntax: ${relativePath(target, file)}: ${verdict.error ?? ''}`);
      }
    }
  }

  const patchFile = typeof report.manifest.bundlePatch === 'string'
    ? join(target, report.manifest.bundlePatch)
    : undefined;
  if (patchFile !== undefined) {
    report.patch.file = patchFile;
    if (!existsSync(patchFile)) {
      report.patch.problem = 'missing';
      problems.push('bundle-patch-missing');
    } else {
      // A structural sniff only: the loader owns real YAML parsing, and a tab or a
      // missing top-level sequence is what actually breaks these files.
      const lines = readFileSync(patchFile, 'utf8').split('\n');
      const firstMeaningful = lines.find((line) => line.trim() !== '' && !line.trim().startsWith('#'));
      if (firstMeaningful !== undefined && !/^-|^insert:/.test(firstMeaningful.trim())) {
        report.patch.problem = 'not-a-loader-patch';
        problems.push('bundle-patch-not-a-sequence');
      }
      if (lines.some((line) => /^\t/.test(line))) {
        report.patch.problem = 'tab-indent';
        problems.push('bundle-patch-tab-indent');
      }
    }
  }

  const clientRel = manifest.value === undefined ? undefined : clientExportOf(manifest.value);
  if (clientRel !== undefined) {
    const clientFile = join(target, clientRel);
    report.client = { file: clientFile, exists: existsSync(clientFile) };
    if (!report.client.exists) problems.push('client-bundle-missing');
  }

  if (options.git !== false) {
    report.git = gitState(target);
    if (report.git.repo === true && (report.git.dirty ?? []).length > 0) {
      // Dirty is a fact, not a failure: uncommitted work is normal during a repair.
      report.git.dirtyNote = 'uncommitted changes present';
    }
  }

  report.ok = problems.length === 0;
  return report;
}

/**
 * Timestamp suffix used for backups and snapshots.
 * @returns {string} e.g. `20261128-115003`.
 */
export function stamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${String(now.getFullYear())}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/**
 * Rewrite files that carry a byte-order mark as plain UTF-8.
 *
 * The body is kept byte-for-byte: only the mark is removed, so a repair never
 * reformats a manifest. A JSON file must still parse after stripping, otherwise it
 * is reported and left alone.
 *
 * @param {string} target - package directory.
 * @returns {{ fixed: object[], skipped: object[] }} what changed and what was left alone.
 */
export function fixEncoding(target) {
  const fixed = [];
  const skipped = [];
  const files = walkFiles(target, (name) => name.endsWith('.json') || name.endsWith('.yml') || name.endsWith('.yaml'));
  for (const file of files) {
    const raw = readFileSync(file);
    const bom = bomOf(raw);
    if (bom === null) continue;
    const text = decodeWithoutBom(raw, bom);
    const isJson = file.endsWith('.json');
    if (isJson) {
      try {
        JSON.parse(text);
      } catch (error) {
        skipped.push({ file, reason: `still invalid without the mark: ${messageOf(error)}` });
        continue;
      }
    } else if (text.trim() === '') {
      skipped.push({ file, reason: 'empty after removing the mark' });
      continue;
    }
    const backup = `${file}.bak-${stamp()}`;
    copyFileSync(file, backup);
    writeFileSync(file, text, 'utf8');
    fixed.push({ file, bom, backup, bytes: Buffer.byteLength(text, 'utf8') });
  }
  return { fixed, skipped };
}

/**
 * Discard local changes with `git checkout --`, the smallest recovery step.
 *
 * @param {string} target - package directory.
 * @param {string[]} [files] - repo-relative paths; omitted means every dirty path.
 * @returns {{ restored: string[], error?: string }} the outcome.
 */
export function restoreFiles(target, files) {
  const state = gitState(target);
  if (state.repo !== true) return { restored: [], error: 'not a git repository' };
  const paths = files !== undefined && files.length > 0 ? files : (state.dirty ?? []);
  if (paths.length === 0) return { restored: [] };
  const result = run('git', ['-C', target, 'checkout', '--', ...paths]);
  if (!result.ok) return { restored: [], error: result.stderr.trim() || result.error };
  return { restored: paths };
}

/**
 * Copy one package tree into a destination directory.
 *
 * @param {string} from - source directory.
 * @param {string} to - destination directory.
 * @returns {{ files: number, bytes: number }} what was copied.
 */
export function copyTree(from, to) {
  let files = 0;
  let bytes = 0;
  for (const file of walkFiles(from, () => true)) {
    const out = join(to, relativePath(from, file));
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(file, out);
    files += 1;
    bytes += statSync(file).size;
  }
  mkdirSync(to, { recursive: true });
  return { files, bytes };
}

/**
 * Copy one package tree into a snapshot directory.
 *
 * @param {string} target - package directory.
 * @param {string} snapshotRoot - where snapshots live.
 * @returns {{ path: string, files: number, bytes: number }} the snapshot.
 */
export function snapshot(target, snapshotRoot) {
  const destination = join(snapshotRoot, stamp());
  const copy = copyTree(target, destination);
  return { path: destination, files: copy.files, bytes: copy.bytes };
}

/**
 * List snapshots under one root, newest first.
 *
 * @param {string} snapshotRoot - where snapshots live.
 * @returns {object[]} snapshots with path, count and byte size.
 */
export function listSnapshots(snapshotRoot) {
  let entries;
  try {
    entries = readdirSync(snapshotRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const path = join(snapshotRoot, entry.name);
      const files = walkFiles(path, () => true);
      const bytes = files.reduce((total, file) => total + statSync(file).size, 0);
      return { path, at: entry.name, files: files.length, bytes };
    })
    .sort((left, right) => (left.at < right.at ? 1 : -1));
}

/**
 * Restore one snapshot, snapshotting the current tree first.
 *
 * Files that exist now but not in the snapshot are reported, never deleted: a
 * restore must not destroy evidence of what went wrong.
 *
 * @param {string} target - package directory.
 * @param {string} snapshotPath - a directory returned by {@link snapshot}.
 * @param {string} snapshotRoot - where the pre-restore snapshot goes.
 * @returns {{ restored: number, extra: string[], preRestore: string }} the outcome.
 */
export function restoreSnapshot(target, snapshotPath, snapshotRoot) {
  if (!existsSync(snapshotPath)) throw new Error(`snapshot not found: ${snapshotPath}`);
  const preRestorePath = join(snapshotRoot, `pre-restore-${stamp()}`);
  copyTree(target, preRestorePath);
  let restored = 0;
  for (const file of walkFiles(snapshotPath, () => true)) {
    const out = join(target, relativePath(snapshotPath, file));
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(file, out);
    restored += 1;
  }
  const inSnapshot = new Set(walkFiles(snapshotPath, () => true).map((file) => relativePath(snapshotPath, file)));
  const extra = walkFiles(target, () => true)
    .map((file) => relativePath(target, file))
    .filter((entry) => !inSnapshot.has(entry));
  return { restored, extra, preRestore: preRestorePath };
}

/**
 * Read whether one bundle is selected in a profile.
 *
 * The safe-mode switch needs the **current** answer, not the one the host started
 * with, so this reads the manifest every time it is asked.
 *
 * @param {string} profileDir - profile directory, or '' when unknown.
 * @param {string} bundleName - bundle package name.
 * @returns {{ available: boolean, selected: boolean, bundles: string[], error?: string }} the state.
 */
export function bundleState(profileDir, bundleName) {
  if (profileDir === '') {
    return { available: false, selected: false, bundles: [], error: 'profile directory unknown' };
  }
  const reading = readJsonFile(join(profileDir, 'package.json'));
  if (!reading.exists || reading.value === undefined) {
    return { available: false, selected: false, bundles: [], error: reading.problem ?? 'profile manifest unreadable' };
  }
  const bundles = Array.isArray(reading.value.dsh?.profile?.bundles) ? reading.value.dsh.profile.bundles : [];
  return { available: true, selected: bundles.includes(bundleName), bundles };
}

/**
 * Turn one bundle on or off in the profile manifest — the safe mode.
 *
 * Only the selection list changes: the dependency stays recorded, exactly as the
 * plugin manager does it when a bundle is disabled. A restart applies it.
 *
 * @param {string} profileDir - the profile directory.
 * @param {string} bundleName - bundle package name.
 * @param {boolean} enabled - whether the profile should select it.
 * @returns {{ changed: boolean, bundles: string[], backup?: string, error?: string }} the outcome.
 */
export function safeMode(profileDir, bundleName, enabled) {
  const manifestFile = join(profileDir, 'package.json');
  const reading = readJsonFile(manifestFile);
  if (!reading.exists || reading.value === undefined) {
    return { changed: false, bundles: [], error: reading.problem ?? 'profile manifest unreadable' };
  }
  const manifest = reading.value;
  manifest.dsh = manifest.dsh ?? {};
  manifest.dsh.profile = manifest.dsh.profile ?? {};
  const current = Array.isArray(manifest.dsh.profile.bundles) ? [...manifest.dsh.profile.bundles] : [];
  const present = current.includes(bundleName);
  if (enabled === present) return { changed: false, bundles: current };
  const next = enabled ? [...current, bundleName] : current.filter((name) => name !== bundleName);
  manifest.dsh.profile.bundles = next;
  const backup = `${manifestFile}.bak-${stamp()}`;
  writeFileSync(backup, reading.text, 'utf8');
  // Written without a BOM on purpose: this file is read with the same JSON.parse.
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { changed: true, bundles: next, backup };
}

// ── backup sets ──────────────────────────────────────────────────────────────
//
// A snapshot of the package alone is not enough to recover a broken start. The
// failure that started this bundle was a package manifest DSH could not read, and
// the recovery had to touch two places: the package tree *and* the profile that
// selects it (bundle list, patch layer). So one backup set holds both, plus the
// metadata that makes a history readable: when, why, which commit, what was dirty.

/** Profile-root files worth restoring: the ones DSH reads at startup. */
const PROFILE_FILES = ['package.json', 'cordis.yml', 'cordis.patch.yml', 'compatibility.json'];

/** File that marks one directory under the backup root as a backup set. */
export const BACKUP_META = 'backup.json';

/**
 * Profile files a restore would put back.
 *
 * Kept to an explicit list: the profile also holds `pnpm-lock.yaml`, every
 * `.bak-*` this kit has ever written, and the manager's own state, and restoring
 * those would undo unrelated work.
 *
 * @param {string} profileDir - the profile directory.
 * @returns {string[]} file names relative to it.
 */
export function profileFilesOf(profileDir) {
  const names = new Set();
  for (const name of PROFILE_FILES) {
    if (existsSync(join(profileDir, name))) names.add(name);
  }
  try {
    for (const entry of readdirSync(profileDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^cordis.*\.ya?ml$/.test(entry.name)) continue;
      names.add(entry.name);
    }
  } catch {
    /* an unreadable profile simply contributes no extra patch files */
  }
  return [...names];
}

/**
 * Turn a free-form label into a directory-name suffix.
 * @param {string} label - user text.
 * @returns {string} `[a-z0-9-]{0,32}`, possibly empty.
 */
function slugOf(label) {
  return String(label ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

/**
 * Write one backup set: the package tree and the profile files that select it.
 *
 * @param {string} target - package directory.
 * @param {string} profileDir - profile directory, or '' when unknown.
 * @param {string} backupRoot - where backup sets live.
 * @param {{ label?: string, note?: string }} [options] - history text.
 * @returns {any} the backup's metadata.
 */
export function createBackup(target, profileDir, backupRoot, options = {}) {
  const at = stamp();
  const slug = slugOf(options.label);
  const base = join(backupRoot, slug === '' ? at : `${at}-${slug}`);
  // Two clicks in the same second must not merge into one directory: the second
  // set would overwrite the first and the history would lose a state silently.
  let path = base;
  for (let suffix = 2; existsSync(path); suffix += 1) path = `${base}-${String(suffix)}`;
  const copy = copyTree(target, join(path, 'kit'));
  const files = [];
  if (profileDir !== '') {
    for (const name of profileFilesOf(profileDir)) {
      const to = join(path, 'profile', name);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(profileDir, name), to);
      files.push(name);
    }
  }
  const git = gitState(target);
  const meta = {
    version: 1,
    at,
    label: String(options.label ?? ''),
    note: String(options.note ?? ''),
    kit: {
      path: target,
      head: git.head ?? null,
      dirty: git.dirty ?? [],
      files: copy.files,
      bytes: copy.bytes,
    },
    profile: { dir: profileDir, files },
  };
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, BACKUP_META), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  pruneBackups(backupRoot);
  return { path, ...meta };
}

/**
 * List backup sets, newest first.
 *
 * A directory without {@link BACKUP_META} is still listed: the earlier snapshot
 * layout (package tree at the root) is a valid restore source, and hiding it would
 * strand anyone who already has one.
 *
 * @param {string} backupRoot - where backup sets live.
 * @returns {any[]} entries with path, time, label, size and origin facts.
 */
export function listBackups(backupRoot) {
  let entries;
  try {
    entries = readdirSync(backupRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const path = join(backupRoot, entry.name);
    const reading = readJsonFile(join(path, BACKUP_META));
    if (reading.value !== undefined) {
      const meta = reading.value;
      found.push({
        kind: 'backup',
        path,
        at: typeof meta.at === 'string' ? meta.at : entry.name,
        label: typeof meta.label === 'string' ? meta.label : '',
        note: typeof meta.note === 'string' ? meta.note : '',
        files: Number(meta.kit?.files ?? 0),
        bytes: Number(meta.kit?.bytes ?? 0),
        head: meta.kit?.head ?? null,
        dirty: Array.isArray(meta.kit?.dirty) ? meta.kit.dirty : [],
        profileFiles: Array.isArray(meta.profile?.files) ? meta.profile.files : [],
      });
      continue;
    }
    // Legacy snapshot: the tree sits at the root, no metadata.
    const files = walkFiles(path, () => true);
    found.push({
      kind: 'snapshot',
      path,
      at: entry.name,
      label: '',
      note: '旧版快照（只含套件树）',
      files: files.length,
      bytes: files.reduce((total, file) => total + statSync(file).size, 0),
      head: null,
      dirty: [],
      profileFiles: [],
    });
  }
  return found.sort((left, right) => {
    if (left.at !== right.at) return left.at < right.at ? 1 : -1;
    // Same second: the `-2`, `-3` suffix of the unique path carries the order.
    return left.path < right.path ? 1 : -1;
  });
}

/**
 * Restore one backup set over the package and the profile.
 *
 * The current state is backed up first, and files that exist now but not in the
 * set are reported rather than deleted.
 *
 * @param {string} target - package directory.
 * @param {string} profileDir - profile directory, or '' to skip profile files.
 * @param {string} backupPath - an entry path from {@link listBackups}.
 * @param {string} backupRoot - where the pre-restore set goes.
 * @returns {{ restoredKit: number, restoredProfile: string[], extra: string[], preBackup: string }} the outcome.
 */
export function restoreBackup(target, profileDir, backupPath, backupRoot) {
  if (!existsSync(backupPath)) throw new Error(`backup not found: ${backupPath}`);
  const preBackup = createBackup(target, profileDir, backupRoot, {
    label: 'auto:before-restore',
    note: backupPath,
  });
  const kitSource = existsSync(join(backupPath, 'kit')) ? join(backupPath, 'kit') : backupPath;
  let restoredKit = 0;
  for (const file of walkFiles(kitSource, () => true)) {
    const to = join(target, relativePath(kitSource, file));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(file, to);
    restoredKit += 1;
  }
  const restoredProfile = [];
  for (const name of profileFilesOf(join(backupPath, 'profile'))) {
    if (profileDir === '') break;
    copyFileSync(join(backupPath, 'profile', name), join(profileDir, name));
    restoredProfile.push(name);
  }
  const inBackup = new Set(walkFiles(kitSource, () => true).map((file) => relativePath(kitSource, file)));
  const extra = walkFiles(target, () => true)
    .map((file) => relativePath(target, file))
    .filter((entry) => !inBackup.has(entry));
  return { restoredKit, restoredProfile, extra, preBackup: preBackup.path };
}

/**
 * Drop the oldest automatic backups, never a hand-made one.
 *
 * Every restore and every pre-write backup appends a set, and a set is ~0.4 MB.
 * Manual backups are the history a person curates, so they are left alone.
 *
 * @param {string} backupRoot - where backup sets live.
 * @param {number} [keepAuto] - how many automatic sets to keep.
 * @returns {string[]} removed paths.
 */
export function pruneBackups(backupRoot, keepAuto = 20) {
  const automatic = listBackups(backupRoot).filter((entry) => entry.kind === 'backup' && entry.label.startsWith('auto:'));
  const removed = [];
  for (const entry of automatic.slice(keepAuto)) {
    try {
      rmSync(entry.path, { recursive: true, force: true });
      removed.push(entry.path);
    } catch {
      /* a locked directory keeps the history, which is the safe direction */
    }
  }
  return removed;
}
