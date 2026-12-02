/**
 * The rescue pill's placement contract: session-only visibility, edge snapping, memory.
 *
 * The pill is the one control that must survive the UI being broken, so its geometry is
 * plain arithmetic — testable here without a browser, and cheap enough to run on every
 * pointer move.
 *
 * Run: node test/run.mjs
 * @module test/placement.test
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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

/** Minimal React surface: the bundle only builds elements. */
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: 'Fragment',
  memo: (component) => component,
  useRef: (value) => ({ current: value }),
  useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (factory) => factory,
};

/** Load the bundle exactly as the client module loader does. */
function loadBundle() {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const entries = [];
  const windowStub = { __ModuleLoader__: { load: (entry) => { entries.push(entry); } } };
  new Function('window', 'require', source)(windowStub, (id) => {
    if (id === 'react') return React;
    throw new Error(`unexpected require: ${id}`);
  });
  assert.equal(entries.length, 1, 'one client module entry');
  return entries[0].factory((id) => {
    if (id === 'react') return React;
    throw new Error(`unexpected require: ${id}`);
  });
}

const bundle = loadBundle();
const SIZE = { width: 88, height: 32 };
const VIEW = { width: 1200, height: 800 };

test('the pill only shows in a conversation', () => {
  const withSession = { querySelector: (selector) => (selector === '[data-conversation-session]' ? {} : null) };
  const home = { querySelector: () => null };
  assert.equal(bundle.inSessionView(withSession), true);
  assert.equal(bundle.inSessionView(home), false, 'no session view, no pill');
  assert.equal(bundle.inSessionView(undefined), false, 'no document, nothing to show');
  const throwing = { querySelector() { throw new Error('detached'); } };
  assert.equal(bundle.inSessionView(throwing), false, 'a detached document is not a crash');
});

test('a placement is clamped inside the window', () => {
  const margin = bundle.EDGE_MARGIN;
  assert.deepEqual(bundle.clampPlace({ x: -50, y: -50 }, SIZE, VIEW), { x: margin, y: margin });
  assert.deepEqual(
    bundle.clampPlace({ x: 5000, y: 5000 }, SIZE, VIEW),
    { x: VIEW.width - SIZE.width - margin, y: VIEW.height - SIZE.height - margin },
  );
  assert.deepEqual(bundle.clampPlace({ x: 400, y: 300 }, SIZE, VIEW), { x: 400, y: 300 }, 'inside stays put');
});

test('a release near an edge snaps to it, and only then', () => {
  const margin = bundle.EDGE_MARGIN;
  const nearRight = bundle.snapToEdge({ x: VIEW.width - SIZE.width - 20, y: 300 }, SIZE, VIEW);
  assert.equal(nearRight.edge, 'right');
  assert.equal(nearRight.x, VIEW.width - SIZE.width - margin);
  const nearTop = bundle.snapToEdge({ x: 400, y: 20 }, SIZE, VIEW);
  assert.equal(nearTop.edge, 'top');
  assert.equal(nearTop.y, margin);
  const middle = bundle.snapToEdge({ x: 400, y: 300 }, SIZE, VIEW);
  assert.equal(middle.edge, null, 'the middle of the screen is not an edge');
  assert.deepEqual({ x: middle.x, y: middle.y }, { x: 400, y: 300 });
});

test('the default corner sits bottom-right, above the composer', () => {
  const place = bundle.defaultPlace(SIZE, VIEW);
  assert.equal(place.edge, 'right');
  assert.equal(place.x, VIEW.width - SIZE.width - bundle.EDGE_MARGIN);
  assert.ok(place.y < VIEW.height - SIZE.height, 'above the composer');
});

test('the placement survives a reload, and a broken store is harmless', () => {
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, value),
  };
  assert.equal(bundle.loadPlacement(storage), null, 'nothing saved yet');
  bundle.savePlacement({ x: 120.4, y: 340.6, collapsed: true }, storage);
  assert.deepEqual(bundle.loadPlacement(storage), { x: 120, y: 341, collapsed: true });
  assert.equal(bundle.loadPlacement({ getItem() { throw new Error('blocked'); } }), null);
  assert.equal(bundle.loadPlacement(undefined), null);
  assert.doesNotThrow(() => bundle.savePlacement({ x: 1, y: 2, collapsed: false }, { setItem() { throw new Error('full'); } }));
});

test('the panel opens on the side of the pill and flips when there is no room', () => {
  const rightPill = { x: VIEW.width - SIZE.width - bundle.EDGE_MARGIN, y: 300, edge: 'right' };
  const rightPanel = bundle.panelPlacement(rightPill, SIZE, VIEW, { width: 460, height: 420 });
  assert.equal(rightPanel.style.right, `${String(bundle.EDGE_MARGIN)}px`);
  assert.equal(rightPanel.style.left, 'auto');
  assert.equal(rightPanel.style.top, `${String(300 + SIZE.height + bundle.EDGE_MARGIN)}px`, 'below the pill');

  const leftPill = { x: bundle.EDGE_MARGIN, y: 300, edge: 'left' };
  const leftPanel = bundle.panelPlacement(leftPill, SIZE, VIEW, { width: 460, height: 420 });
  assert.equal(leftPanel.style.left, `${String(bundle.EDGE_MARGIN)}px`, 'a left pill opens a left panel');
  assert.equal(leftPanel.style.right, 'auto');

  const lowPill = { x: bundle.EDGE_MARGIN, y: VIEW.height - SIZE.height - bundle.EDGE_MARGIN, edge: 'left' };
  const flipped = bundle.panelPlacement(lowPill, SIZE, VIEW, { width: 460, height: 420 });
  assert.equal(flipped.style.top, 'auto', 'no room below: it opens upward');
  assert.ok(Number.parseInt(flipped.style.bottom, 10) > 0);
});

test('the dot stays flush when the shape changes', () => {
  // The gap the person saw: the drop snapped with the expanded width, then the pill shrank,
  // and the dot sat inset by the width difference.
  const size = { width: 84, height: 32 };
  const dot = bundle.DOT_SIZE;
  const dropped = bundle.afterDrop({ x: VIEW.width - size.width - 6, y: 300 }, size, VIEW, dot);
  assert.equal(dropped.collapsed, true);
  assert.equal(dropped.place.x + dot.width, VIEW.width - bundle.EDGE_MARGIN, 'the dot itself is flush');
  // Re-aligning a dot that already claims the edge is idempotent, whatever its size.
  const realigned = bundle.alignToEdge(dropped.place, 'right', dot, VIEW);
  assert.equal(realigned.x, dropped.place.x);
  const leftDot = bundle.alignToEdge({ x: 200, y: 300 }, 'left', dot, VIEW);
  assert.equal(leftDot.x, bundle.EDGE_MARGIN);
  const topDot = bundle.alignToEdge({ x: 200, y: 300 }, 'top', dot, VIEW);
  assert.equal(topDot.y, bundle.EDGE_MARGIN);
  const bottomDot = bundle.alignToEdge({ x: 200, y: 300 }, 'bottom', dot, VIEW);
  assert.equal(bottomDot.y, VIEW.height - dot.height - bundle.EDGE_MARGIN);
  assert.equal(bundle.alignToEdge({ x: 200, y: 300 }, null, dot, VIEW).edge, null, 'no edge, no aligning');
});

test('a drop against an edge turns the pill into a dot, a drop in the middle does not', () => {
  const dot = { width: 30, height: 30 };
  const nearRight = bundle.afterDrop({ x: VIEW.width - dot.width - 6, y: 300 }, dot, VIEW);
  assert.equal(nearRight.place.edge, 'right');
  assert.equal(nearRight.collapsed, true, 'parked at the edge, so it shrinks');
  assert.equal(nearRight.place.x + dot.width, VIEW.width - bundle.EDGE_MARGIN, 'flush against the right edge');
  const middle = bundle.afterDrop({ x: 400, y: 300 }, dot, VIEW);
  assert.equal(middle.place.edge, null);
  assert.equal(middle.collapsed, false, 'left in the open, so it stays readable');
});

console.log(`\n${String(passed)} passed, ${String(failures.length)} failed`);
if (failures.length > 0) process.exitCode = 1;
