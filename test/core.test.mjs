/**
 * The rescue core's contract: what it calls broken, and what a repair leaves behind.
 *
 * Every case is built in a throwaway directory, because the core's whole job is
 * reading and rewriting files — the failure this is built for is a file that
 * *looks* fine and is not.
 *
 * Run: node test/run.mjs
 * @module test/core.test
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bomOf,
  defaultTarget,
  diagnose,
  fixEncoding,
  listSnapshots,
  restoreFiles,
  restoreSnapshot,
  safeMode,
  snapshot,
  walkFiles,
} from '../lib/core.js';

let passed = 0;
const failures = [];
/**
 * Register and run one check.
 * @param {string} name - what it proves.
 * @param {() => void} fn - body.
 */
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

/** A fresh fixture root. */
const roots = [];
/**
 * Build a fixture root.
 * @returns {string} its absolute path.
 */
function root() {
  const path = mkdtempSync(join(tmpdir(), 'dsh-repair-'));
  roots.push(path);
  return path;
}

const MANIFEST = {
  name: '@local/fixture',
  version: '1.0.0',
  type: 'module',
  exports: { '.': { default: './lib/index.js' }, './client': { default: './lib/client.js' } },
  dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
};

/**
 * Write a package tree.
 * @param {object} [options] - overrides.
 * @param {any} [options.manifest] - manifest object.
 * @param {string} [options.patch] - patch content.
 * @param {boolean} [options.client] - whether the client bundle exists.
 * @returns {string} the package directory.
 */
function fixture(options = {}) {
  const dir = join(root(), 'pkg');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  mkdirSync(join(dir, 'locale'), { recursive: true });
  mkdirSync(join(dir, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(options.manifest ?? MANIFEST, null, 2)}\n`);
  writeFileSync(join(dir, 'cordis.patch.yml'), options.patch ?? "- insert:\n    - id: fixture\n      name: '@local/fixture'\n");
  writeFileSync(join(dir, 'lib', 'index.js'), 'export const name = "fixture";\nexport function apply() {}\n');
  if (options.client !== false) writeFileSync(join(dir, 'lib', 'client.js'), 'window.__x__ = 1;\n');
  writeFileSync(join(dir, 'locale', 'zh.json'), '{\n  "meta": { "title": "fixture" }\n}\n');
  writeFileSync(join(dir, 'node_modules', 'dep', 'package.json'), '{ not json at all');
  return dir;
}

/** Put a UTF-8 BOM in front of a file. */
function addBom(file) {
  writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), readFileSync(file)]));
}

/** Put a UTF-16LE BOM (and encoding) on a file. */
function toUtf16(file) {
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
}

/** Run one git command inside a directory. */
function git(dir, args) {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

test('a clean tree has no problems', () => {
  const dir = fixture();
  const report = diagnose(dir);
  assert.deepEqual(report.problems, []);
  assert.equal(report.ok, true);
  assert.equal(report.manifest.name, '@local/fixture');
  assert.equal(report.client.exists, true);
});

test('dependencies are not part of the repair', () => {
  const dir = fixture();
  const files = walkFiles(dir, () => true);
  assert.equal(files.some((file) => file.includes('node_modules')), false);
});

test('a BOM on a locale file is reported, then repaired byte-for-byte', () => {
  const dir = fixture();
  const file = join(dir, 'locale', 'zh.json');
  const before = readFileSync(file, 'utf8');
  addBom(file);
  const broken = diagnose(dir);
  assert.equal(broken.ok, false);
  assert.ok(broken.problems.some((problem) => problem.startsWith('bom:utf8: locale')));
  const result = fixEncoding(dir);
  assert.equal(result.fixed.length, 1);
  assert.equal(bomOf(readFileSync(file)), null);
  assert.equal(readFileSync(file, 'utf8'), before, 'only the mark is removed');
  assert.equal(existsSync(result.fixed[0].backup), true);
  assert.deepEqual(diagnose(dir).problems, []);
});

test('a BOM on the manifest is the failure that breaks DSH, and it is repairable', () => {
  const dir = fixture();
  const file = join(dir, 'package.json');
  addBom(file);
  const report = diagnose(dir);
  assert.equal(report.manifest.bom, 'utf8');
  assert.ok(report.problems.includes('manifest-bom:utf8'));
  fixEncoding(dir);
  assert.doesNotThrow(() => JSON.parse(readFileSync(file, 'utf8')));
  assert.equal(diagnose(dir).ok, true);
});

test('a UTF-16 manifest is re-encoded, not just trimmed', () => {
  const dir = fixture();
  const file = join(dir, 'package.json');
  toUtf16(file);
  assert.equal(bomOf(readFileSync(file)), 'utf16le');
  assert.throws(() => JSON.parse(readFileSync(file, 'utf8')));
  fixEncoding(dir);
  assert.equal(bomOf(readFileSync(file)), null);
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(parsed.name, '@local/fixture');
});

test('a file that no longer parses is reported with its error', () => {
  const dir = fixture();
  writeFileSync(join(dir, 'lib', 'broken.js'), 'export function x( {\n');
  const report = diagnose(dir);
  assert.equal(report.ok, false);
  const problem = report.problems.find((entry) => entry.startsWith('syntax: lib/broken.js') || entry.startsWith('syntax: lib\\broken.js'));
  assert.ok(problem !== undefined, `expected a syntax problem, got ${JSON.stringify(report.problems)}`);
});

test('a missing client bundle is reported', () => {
  const dir = fixture({ client: false });
  const report = diagnose(dir);
  assert.ok(report.problems.includes('client-bundle-missing'));
});

test('a tab-indented bundle patch is reported', () => {
  const dir = fixture({ patch: '- insert:\n\t- id: fixture\n' });
  const report = diagnose(dir);
  assert.ok(report.problems.includes('bundle-patch-tab-indent'));
});

test('snapshot then restore brings the file back and keeps the newer one', () => {
  const dir = fixture();
  const snapRoot = join(root(), 'snapshots');
  const taken = snapshot(dir, snapRoot);
  assert.ok(taken.files >= 5);
  writeFileSync(join(dir, 'lib', 'index.js'), 'export const name = "changed";\n');
  writeFileSync(join(dir, 'lib', 'extra.js'), 'export const extra = 1;\n');
  const restored = restoreSnapshot(dir, taken.path, snapRoot);
  assert.equal(readFileSync(join(dir, 'lib', 'index.js'), 'utf8').replace(/\r\n/g, '\n'), 'export const name = "fixture";\nexport function apply() {}\n');
  assert.deepEqual(restored.extra, ['lib/extra.js'], 'the newer file is kept, not deleted');
  assert.ok(existsSync(join(dir, 'lib', 'extra.js')));
  assert.equal(listSnapshots(snapRoot).length >= 1, true);
});

test('restore-files discards local edits through git', () => {
  const dir = fixture();
  git(dir, ['init']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'fixture']);
  writeFileSync(join(dir, 'lib', 'index.js'), 'export const name = "dirty";\n');
  const dirty = diagnose(dir).git;
  assert.equal(dirty.repo, true);
  assert.deepEqual(dirty.dirty, ['lib/index.js']);
  const result = restoreFiles(dir);
  assert.deepEqual(result.restored, ['lib/index.js']);
  // git's own checkout applies core.autocrlf; the content, not the endings, is the point.
  assert.equal(
    readFileSync(join(dir, 'lib', 'index.js'), 'utf8').replace(/\r\n/g, '\n'),
    'export const name = "fixture";\nexport function apply() {}\n',
  );
  assert.deepEqual(diagnose(dir).git.dirty, []);
});

test('safe mode drops the bundle from the selection and keeps the dependency', () => {
  const profile = join(root(), 'profiles', 'desktop');
  mkdirSync(profile, { recursive: true });
  const manifest = {
    name: 'dsh-profile-desktop',
    private: true,
    dependencies: { '@local/fixture': 'link:D:/x' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@local/fixture'] } },
  };
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const off = safeMode(profile, '@local/fixture', false);
  assert.equal(off.changed, true);
  assert.deepEqual(off.bundles, ['@deepseek-ai/dsh-base']);
  const written = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'));
  assert.deepEqual(written.dsh.profile.bundles, ['@deepseek-ai/dsh-base']);
  assert.equal(written.dependencies['@local/fixture'], 'link:D:/x', 'the dependency stays recorded');
  assert.equal(bomOf(readFileSync(join(profile, 'package.json'))), null);
  assert.equal(existsSync(off.backup), true);
  const on = safeMode(profile, '@local/fixture', true);
  assert.deepEqual(on.bundles, ['@deepseek-ai/dsh-base', '@local/fixture']);
  assert.equal(safeMode(profile, '@local/fixture', true).changed, false);
});

test('the default target is a sibling dsh-kit', () => {
  assert.match(defaultTarget(), /dsh-kit$/);
});

for (const path of roots) rmSync(path, { recursive: true, force: true });
console.log(`\n${String(passed)} passed, ${String(failures.length)} failed`);
if (failures.length > 0) process.exitCode = 1;
