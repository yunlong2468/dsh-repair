/**
 * The rescue panel's layout and interaction contract (client UI v5).
 *
 * The old panel was one flat list: raw facts, a JSON log, six pill buttons and a paragraph of
 * explanation all at once. v5 turns it into a calm card — a status card, three quick-action
 * tiles, one switch row, a backup list and a collapsed details drawer — and makes the backup
 * history load on open, restores a two-click gesture, and Escape close the panel.
 *
 * A tiny stateful React stand-in drives the real component through those paths without a
 * browser; nothing here stubs the component itself.
 *
 * Run: node test/run.mjs
 * @module test/panel.test
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
/**
 * Register and run one async check.
 * @param {string} name - what it proves.
 * @param {() => Promise<void> | void} fn - body.
 */
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

// ── stateful mini React ──────────────────────────────────────────────────────
let hookStore = [];
let hookIndex = 0;
let rerenderRequested = false;
let effectsToRun = [];
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: 'Fragment',
  memo: (c) => c,
  useState(init) {
    const i = hookIndex++;
    if (!(i in hookStore)) hookStore[i] = typeof init === 'function' ? init() : init;
    const set = (v) => {
      hookStore[i] = typeof v === 'function' ? v(hookStore[i]) : v;
      rerenderRequested = true;
    };
    return [hookStore[i], set];
  },
  useRef(init) {
    const i = hookIndex++;
    if (!(i in hookStore)) hookStore[i] = { current: init };
    return hookStore[i];
  },
  useEffect(fn, deps) {
    const i = hookIndex++;
    const prev = hookStore[i];
    const changed = prev === undefined || deps === undefined || prev.deps === undefined
      || deps.length !== prev.deps.length || deps.some((d, k) => !Object.is(d, prev.deps[k]));
    if (changed) effectsToRun.push({ i, fn, deps });
  },
  useMemo: (f) => f(),
  useCallback: (f) => f,
};

// ── fake host ────────────────────────────────────────────────────────────────
const facts = {
  ok: false,
  target: 'D:\\demo\\dsh-kit',
  problems: ['locale/zh.json has a UTF-8 BOM'],
  head: '9135694a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e',
  dirty: ['lib/x.js'],
  name: '@local/dsh-kit',
  version: '1.29.0',
  safeMode: { available: true, selected: true },
};
const backups = [
  { kind: 'backup', path: 'C:\\bk\\20261216-141533-改persona前', at: '20261216-141533', label: '改 persona 前', files: 42, profileFiles: ['package.json', 'cordis.patch.yml'] },
  { kind: 'backup', path: 'C:\\bk\\20261216-135002', at: '20261216-135002', label: '', files: 42, profileFiles: [] },
  { kind: 'backup', path: 'C:\\bk\\20261215-220000-auto', at: '20261215-220000', label: 'auto:before-restore', files: 41, profileFiles: ['package.json'] },
];
const calls = [];
let noticePayload = null;

globalThis.fetch = async (url, opts) => {
  if (String(url).includes('/health')) return { json: async () => facts };
  const body = opts?.body ? JSON.parse(opts.body) : {};
  calls.push(body.action);
  let payload;
  if (body.action === 'backups') payload = { ok: true, action: 'backups', result: backups };
  else if (body.action === 'restore-backup') payload = { ok: true, action: 'restore-backup', result: { restoredKit: 40, restoredProfile: ['package.json'], preBackup: 'x' } };
  else if (body.action === 'diagnose') payload = { ok: true, action: 'diagnose', result: facts };
  else payload = noticePayload ?? { ok: true, action: body.action, result: {} };
  return { status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
};
const store = {};
const listeners = new Map();
const saved = { window: globalThis.window, document: globalThis.document, MutationObserver: globalThis.MutationObserver };
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener: (type, fn) => listeners.set(type, fn),
  removeEventListener: (type) => listeners.delete(type),
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.document = {
  querySelector: (sel) => (String(sel).includes('data-conversation-session') ? {} : null),
  createElement: () => ({ dataset: {}, textContent: '', style: {} }),
  head: { appendChild() {} },
};
globalThis.MutationObserver = class { observe() {} disconnect() {} };

const entries = [];
const windowStub = { ...globalThis.window, __ModuleLoader__: { load: (entry) => { entries.push(entry); } } };
new Function('window', 'require', source)(windowStub, (id) => {
  if (id === 'react') return React;
  throw new Error(`unexpected require: ${id}`);
});
const bundle = entries[0].factory((id) => {
  if (id === 'react') return React;
  throw new Error(`unexpected require: ${id}`);
});
const RescuePanel = bundle.RescuePanel;

let tree;
function render() {
  for (let pass = 0; pass < 12; pass += 1) {
    hookIndex = 0;
    effectsToRun = [];
    rerenderRequested = false;
    tree = RescuePanel();
    for (const fx of effectsToRun) {
      hookStore[fx.i] = { deps: fx.deps };
      fx.fn();
    }
    if (!rerenderRequested) break;
  }
}
async function settle() {
  for (let n = 0; n < 6; n += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    render();
  }
}
/** Depth-first search through the rendered element tree. */
function find(node, pred, out = []) {
  if (node === null || node === undefined || typeof node === 'string' || typeof node === 'number') return out;
  if (Array.isArray(node)) { for (const n of node) find(n, pred, out); return out; }
  if (typeof node.type === 'function') return find(node.type(node.props), pred, out);
  if (node.type === 'Fragment') return find(node.children, pred, out);
  if (pred(node)) out.push(node);
  if (node.children) find(node.children, pred, out);
  return out;
}
const byClass = (root, cls) => find(root, (n) => n.props?.className === cls);
/** Visible text of an element tree. */
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node.type === 'function') return textOf(node.type(node.props));
  if (node.type === 'Fragment') return textOf(node.children);
  return textOf(node.children ?? []);
}
const panelOf = () => byClass(tree, 'dshr-panel')[0];

render();
await settle();

await test('starts as the pill; the panel is closed', () => {
  assert.equal(panelOf(), undefined);
  assert.match(textOf(byClass(tree, 'dshr-pill')[0]), /修复/);
});

await test('clicking the pill opens the panel and loads the backup history by itself', async () => {
  const pill = byClass(tree, 'dshr-pill')[0];
  pill.props.onPointerDown({ pointerId: 1, clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} } });
  pill.props.onPointerUp({ pointerId: 1, clientX: 10, clientY: 10, currentTarget: { releasePointerCapture() {} } });
  render();
  await settle();
  assert.ok(panelOf(), 'panel is open');
  assert.ok(calls.includes('backups'), 'history loaded without pressing a button');
  const titles = byClass(panelOf(), 'dshr-itemTitle').map(textOf);
  assert.deepEqual(titles, ['改 persona 前', '手动备份', '还原前自动备份']);
  assert.equal(byClass(panelOf(), 'dshr-item').length, 3);
});

await test('the default view is calm: status, three action tiles, one switch, backups; facts and log stay folded away', () => {
  const panel = panelOf();
  assert.equal(byClass(panel, 'dshr-statusRow').length, 1);
  assert.match(textOf(byClass(panel, 'dshr-statusRow')[0]), /1 个问题需要处理/);
  assert.equal(byClass(panel, 'dshr-problems').length, 1, 'problems are listed as bullets');
  assert.deepEqual(byClass(panel, 'dshr-action').map(textOf).map((t) => t.replace(/\s+/g, '')), ['诊断查套件健康', '去BOM修配置编码', '丢弃改动撤销套件改动']);
  assert.equal(byClass(panel, 'dshr-switch').length, 1, 'safe mode stays a single lever');
  assert.equal(byClass(panel, 'dshr-moreBody').length, 0, 'details closed by default');
  assert.equal(byClass(panel, 'dshr-log').length, 0, 'raw JSON not in the default view');
  assert.equal(byClass(panel, 'dshr-notice').length, 0);
});

await test('a restore takes two clicks: the first arms it, the second sends restore-backup', async () => {
  const restore = byClass(panelOf(), 'dshr-restore');
  assert.equal(restore.length, 3);
  assert.equal(textOf(restore[0]), '还原');
  restore[0].props.onClick();
  render();
  await settle();
  assert.equal(textOf(byClass(panelOf(), 'dshr-restore')[0]), '确认还原');
  assert.equal(byClass(panelOf(), 'dshr-item')[0].props['data-armed'], 'true');
  assert.equal(calls.includes('restore-backup'), false, 'first click never restores');
  byClass(panelOf(), 'dshr-restore')[0].props.onClick();
  render();
  await settle();
  assert.ok(calls.includes('restore-backup'), 'second click restores');
  const notice = byClass(panelOf(), 'dshr-notice')[0];
  assert.ok(notice);
  assert.match(textOf(notice), /已还原：40 个套件文件 \+ 1 个 profile 文件/);
});

await test('an action reports a one-line notice instead of a JSON dump', async () => {
  byClass(panelOf(), 'dshr-action')[0].props.onClick();
  render();
  await settle();
  const notice = byClass(panelOf(), 'dshr-notice')[0];
  assert.equal(textOf(notice), '诊断完成：发现 1 个问题');
  assert.equal(notice.props['data-tone'], 'warn');
  assert.equal(byClass(panelOf(), 'dshr-log').length, 0, 'still folded');
});

await test('details open on demand: facts in Chinese labels, short head, raw log folded here', async () => {
  byClass(panelOf(), 'dshr-moreToggle')[0].props.onClick();
  render();
  await settle();
  const body = byClass(panelOf(), 'dshr-moreBody')[0];
  assert.ok(body);
  const text = textOf(body);
  assert.match(text, /数据源/);
  assert.match(text, /包@local\/dsh-kit 1\.29\.0/);
  assert.match(text, /版本9135694a1b2c/);
  assert.match(text, /未提交 1 个文件/);
  assert.equal(byClass(body, 'dshr-log').length, 1, 'raw log lives only in the details drawer');
  assert.match(textOf(byClass(body, 'dshr-log')[0]), /diagnose →/);
});

await test('Escape closes the panel', async () => {
  assert.equal(typeof listeners.get('keydown'), 'function');
  listeners.get('keydown')({ key: 'Escape' });
  render();
  await settle();
  assert.equal(panelOf(), undefined);
});

await test('the old flat-list controls are gone and the new vocabulary is in the stylesheet', () => {
  assert.doesNotMatch(source, /'备份历史'/, 'no manual history button any more');
  assert.doesNotMatch(source, /className: 'dshr-btn'/);
  for (const cls of ['dshr-statusRow', 'dshr-quick', 'dshr-action', 'dshr-row', 'dshr-section', 'dshr-item', 'dshr-itemTitle', 'dshr-restore', 'dshr-more', 'dshr-moreToggle', 'dshr-log', 'dshr-notice']) {
    assert.ok(source.includes(`.${cls}{`) || source.includes(`.${cls}[`) || source.includes(`.${cls} `), `css has ${cls}`);
  }
  for (const cls of ['dshr-btn', 'dshr-close', 'dshr-actions', 'dshr-facts', 'dshr-switchRow']) {
    assert.equal(source.includes(`.${cls}{`), false, `${cls} css removed`);
  }
});

await test('the colours come from the real DSH theme tokens: dark surface, paired primary button, readable warnings', () => {
  // Dark theme: --dsw-alias-bg-overlay is neutral-700 (97,102,107) — using it as the panel made
  // the card mid-grey. layer-1 is the real surface (35,35,36 dark / white light), layer-2 the card.
  const panelRule = source.slice(source.indexOf('.dshr-panel{'), source.indexOf('.dshr-head{'));
  assert.ok(panelRule.includes('background:var(--dsw-alias-bg-layer-1,'), 'panel sits on layer-1');
  assert.equal(/\.dshr-panel\{[^}]*bg-overlay/.test(source), false, 'panel never uses bg-overlay');
  assert.equal(/\.dshr-statusRow\{[^}]*background:var\(--dsw-alias-bg-layer-1/.test(source), false, 'status strip sits on layer-2');
  const primaryRule = source.slice(source.indexOf('.dshr-primary{'), source.indexOf('.dshr-primary:hover'));
  assert.ok(primaryRule.includes('background:var(--dsw-alias-button-primary-fill,'), 'primary uses the button fill token');
  assert.ok(primaryRule.includes('color:var(--dsw-alias-label-primary-foreground,'), 'text uses the paired foreground token');
  assert.equal(primaryRule.includes('brand-primary'), false, 'brand-primary is a text colour (white in dark), never a white-text fill');
  assert.ok(source.includes('var(--dsw-alias-state-warn-label,'), 'warn text uses the amber label token');
});

await test('pure formatters cover success, warnings and failures', () => {
  assert.deepEqual(bundle.describeResult('diagnose', { ok: true, result: { problems: [] } }), { tone: 'ok', text: '诊断完成：套件状态正常' });
  assert.deepEqual(bundle.describeResult('diagnose', { ok: true, result: { problems: ['a', 'b'] } }), { tone: 'warn', text: '诊断完成：发现 2 个问题' });
  assert.deepEqual(bundle.describeResult('fix-encoding', { ok: true, result: { fixed: [], skipped: [] } }), { tone: 'ok', text: '去 BOM：没有发现带 BOM 的文件' });
  assert.deepEqual(bundle.describeResult('fix-encoding', { ok: true, result: { fixed: [1, 2], skipped: [1] } }), { tone: 'warn', text: '去 BOM：修复 2 个文件，跳过 1 个' });
  assert.deepEqual(bundle.describeResult('restore-files', { ok: true, result: { error: 'not a git repository', restored: [] } }), { tone: 'warn', text: '丢弃改动未执行：not a git repository' });
  assert.deepEqual(bundle.describeResult('backup', { ok: true, result: { kit: { files: 42 } } }), { tone: 'ok', text: '已备份：42 个套件文件' });
  assert.deepEqual(bundle.describeResult('safe-mode-on', { ok: true, result: { changed: true } }), { tone: 'ok', text: '已关闭套件：重启 DSH 后生效' });
  assert.deepEqual(bundle.describeResult('diagnose', { ok: false, why: 'boom' }), { tone: 'error', text: '诊断未完成：boom' });
  assert.equal(bundle.describeBackup({ kind: 'snapshot' }), '旧版快照');
  assert.equal(bundle.describeBackup({ kind: 'backup', label: '' }), '手动备份');
  assert.equal(bundle.describeBackup({ kind: 'backup', label: 'auto:before-restore' }), '还原前自动备份');
  assert.equal(bundle.describeBackup({ kind: 'backup', label: '改 persona 前' }), '改 persona 前');
  assert.equal(bundle.describeBackupMeta({ at: '20261216-141533', files: 42, profileFiles: ['a', 'b'] }), '20261216-141533 · 42 个文件 + profile 2 个');
});

// Restore the globals so other test files see the plain Node environment again.
globalThis.window = saved.window;
delete globalThis.localStorage;
globalThis.document = saved.document;
globalThis.MutationObserver = saved.MutationObserver;

console.log(`\n${String(passed)} passed, ${String(failures.length)} failed`);
if (failures.length > 0) process.exitCode = 1;
