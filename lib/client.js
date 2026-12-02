/**
 * The rescue bundle's browser half: one always-present entry, one panel.
 *
 * A rescue that can only be reached through a CLI or curl is not a rescue — the
 * person looking at a broken transcript needs something on screen to press. So this
 * half registers one frame-wide overlay (a floating pill in the bottom-right) that
 * opens a small panel: health, the facts behind it, and the six repair actions.
 *
 * It talks to its own host routes only (`/dsh-repair/health`, `/dsh-repair/run`),
 * imports nothing but `react`, and shares no code with the kit — if the kit's client
 * bundle is the broken thing, this panel is still the one that can fix it.
 *
 * Authored directly in the DSH client-bundle format (`window.__ModuleLoader__`), so
 * the package needs no build step. `require()` resolves only against the platform
 * module table.
 *
 * @module @local/dsh-repair/client
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-repair',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;

    const React = require('react');
    /** Short alias for element construction. */
    const h = React.createElement;

    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    /** Slot this half occupies: the frame-wide floating layer. */
    const SLOT = 'shell.overlay';

    /** Host route that answers health questions. */
    const HEALTH_ROUTE = '/dsh-repair/health';

    /** Host route that performs one action. */
    const RUN_ROUTE = '/dsh-repair/run';

    /** Header the host requires on mutating calls. */
    const CALLER_HEADER = 'x-dsh-repair';

    /** Styles are injected once and scoped by the `dshr-` prefix. */
    const CSS = `
.dshr-pill{position:fixed;right:16px;bottom:96px;z-index:60;pointer-events:auto;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:16px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.18)}
.dshr-pill:hover,.dshr-pill:focus-visible{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}
.dshr-pill{left:auto;top:auto;touch-action:none;user-select:none;-webkit-user-select:none}
.dshr-pill[data-dragging="true"]{cursor:grabbing;opacity:.9}
.dshr-pill[data-collapsed="true"]{width:30px;height:30px;padding:0;justify-content:center;border-radius:50%;font-size:13px}
.dshr-pill[data-collapsed="false"]{cursor:grab}
.dshr-pill[data-state="bad"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.dshr-pill[data-state="error"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.dshr-panel{position:fixed;right:16px;bottom:140px;z-index:61;pointer-events:auto;width:min(460px,calc(100vw - 32px));max-height:min(62vh,640px);display:flex;flex-direction:column;border-radius:14px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);box-shadow:0 12px 40px rgba(0,0,0,.35);overflow:hidden}
.dshr-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.dshr-title{flex:1;font-size:13px;font-weight:600}
.dshr-close{width:22px;height:22px;padding:0;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:14px;line-height:1;cursor:pointer}
.dshr-close:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dshr-body{padding:12px 14px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.dshr-facts{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-all}
.dshr-status{font-size:12px;line-height:18px;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}
.dshr-status[data-ok="false"]{color:var(--dsw-alias-state-warn-primary)}
.dshr-actions{display:flex;flex-wrap:wrap;gap:6px}
.dshr-btn{height:26px;padding:0 10px;border-radius:13px;border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.dshr-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dshr-btn:disabled{opacity:.45;cursor:default}
.dshr-btn[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.dshr-btn[data-tone="danger"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.dshr-log{font:11px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-base);border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px;max-height:180px;overflow:auto;white-space:pre-wrap;word-break:break-all}
/* Safe mode is a lever, not a pair of buttons: track + knob, 36×20. */
.dshr-switchRow{display:flex;align-items:center;gap:10px;padding:2px 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dshr-switchLabel{flex:1;color:var(--dsw-alias-label-primary)}
.dshr-switch{position:relative;flex:none;width:36px;height:20px;padding:0;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background .15s ease,border-color .15s ease}
.dshr-switch[data-on="true"]{background:var(--dsw-alias-state-success-primary);border-color:transparent}
.dshr-switch:hover:not(:disabled){border-color:var(--dsw-alias-border-l1)}
.dshr-switch:disabled{opacity:.45;cursor:default}
.dshr-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dshr-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-primary);transition:transform .15s ease,background .15s ease}
.dshr-switch[data-on="true"] .dshr-knob{transform:translateX(16px);background:var(--dsw-alias-bg-base)}
.dshr-state{flex:none;min-width:72px;text-align:right;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshr-backupRow{display:flex;align-items:center;gap:6px}
.dshr-input{flex:1;min-width:0;height:26px;box-sizing:border-box;padding:0 10px;border-radius:13px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.dshr-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.8}
.dshr-input:focus{outline:none;border-color:var(--dsw-alias-border-l1)}
`;

    /** Install the stylesheet once per document. */
    function installCss() {
      if (typeof document === 'undefined' || document.querySelector('style[data-plugin="dsh-repair"]') !== null) return;
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-repair';
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    // ── placement ───────────────────────────────────────────────────────────
    //
    // The pill is a rescue button, not part of the layout: it shows only in a conversation,
    // it can be dragged anywhere, and it snaps to the window edge it is dropped near. The
    // arithmetic lives in exported functions so the rules are testable without a browser.

    /** localStorage key that remembers where the pill was left. */
    const STORE_KEY = 'dsh-repair.pill';

    /** Space kept between the pill and the window edge. */
    const EDGE_MARGIN = 4;

    /** A drag shorter than this is a click. */
    const DRAG_THRESHOLD = 4;

    /** Release distance under which the pill snaps to an edge. */
    const SNAP_DISTANCE = 48;

    /** Size of the collapsed dot, matching the stylesheet. */
    const DOT_SIZE = { width: 30, height: 30 };

    /** Fallback pill size before the first measurement. */
    const DEFAULT_SIZE = { width: 88, height: 32 };

    /**
     * Whether the shell is showing a conversation.
     *
     * On the home screen and in settings there is nothing to repair, and a floating button
     * there only covers the UI, so the pill hides itself.
     *
     * @param {any} [doc] - document to inspect.
     * @returns {boolean} true when a session view is mounted.
     */
    function inSessionView(doc) {
      const scope = doc ?? (typeof document === 'undefined' ? undefined : document);
      if (scope === undefined || scope === null || typeof scope.querySelector !== 'function') return false;
      try {
        return scope.querySelector('[data-conversation-session]') !== null;
      } catch {
        return false;
      }
    }

    /**
     * The browser's localStorage, or undefined when it is unavailable or blocked.
     *
     * Read lazily and defensively: evaluating `localStorage` at module load throws or warns
     * in environments that have the name but no store behind it.
     *
     * @returns {any} the store, or undefined.
     */
    function defaultStorage() {
      try {
        return globalThis.localStorage ?? undefined;
      } catch {
        return undefined;
      }
    }

    /**
     * Clamp one placement into the window.
     * @param {{ x: number, y: number }} place - desired top-left.
     * @param {{ width: number, height: number }} size - pill size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @returns {{ x: number, y: number }} clamped placement.
     */
    function clampPlace(place, size, viewport) {
      const maxX = Math.max(EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);
      const maxY = Math.max(EDGE_MARGIN, viewport.height - size.height - EDGE_MARGIN);
      return {
        x: Math.min(Math.max(EDGE_MARGIN, Math.round(Number(place.x) || 0)), maxX),
        y: Math.min(Math.max(EDGE_MARGIN, Math.round(Number(place.y) || 0)), maxY),
      };
    }

    /**
     * Snap to the nearest window edge when the release is close to one.
     * @param {{ x: number, y: number }} place - released top-left.
     * @param {{ width: number, height: number }} size - pill size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @returns {{ x: number, y: number, edge: string | null }} snapped placement.
     */
    function snapToEdge(place, size, viewport) {
      const clamped = clampPlace(place, size, viewport);
      const distances = {
        left: clamped.x - EDGE_MARGIN,
        right: viewport.width - size.width - EDGE_MARGIN - clamped.x,
        top: clamped.y - EDGE_MARGIN,
        bottom: viewport.height - size.height - EDGE_MARGIN - clamped.y,
      };
      let edge = null;
      let best = SNAP_DISTANCE;
      for (const [name, distance] of Object.entries(distances)) {
        if (distance <= best) {
          best = distance;
          edge = name;
        }
      }
      if (edge === null) return { ...clamped, edge: null };
      const snapped = { ...clamped, edge };
      if (edge === 'left') snapped.x = EDGE_MARGIN;
      if (edge === 'right') snapped.x = viewport.width - size.width - EDGE_MARGIN;
      if (edge === 'top') snapped.y = EDGE_MARGIN;
      if (edge === 'bottom') snapped.y = viewport.height - size.height - EDGE_MARGIN;
      return snapped;
    }

    /**
     * Put a pill flush against the edge it claims, using its current size.
     *
     * The pill changes shape when it collapses, so "flush" is a different coordinate before
     * and after. Snapping once with the expanded width leaves the dot inset by the width
     * difference — that is the gap this fixes.
     *
     * @param {{ x: number, y: number }} place - current top-left.
     * @param {string | null | undefined} edge - edge to stay on.
     * @param {{ width: number, height: number }} size - current size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @returns {{ x: number, y: number, edge: string | null }} aligned placement.
     */
    function alignToEdge(place, edge, size, viewport) {
      const clamped = clampPlace(place, size, viewport);
      if (edge !== 'left' && edge !== 'right' && edge !== 'top' && edge !== 'bottom') {
        return { ...clamped, edge: null };
      }
      const aligned = { ...clamped, edge };
      if (edge === 'left') aligned.x = EDGE_MARGIN;
      if (edge === 'right') aligned.x = viewport.width - size.width - EDGE_MARGIN;
      if (edge === 'top') aligned.y = EDGE_MARGIN;
      if (edge === 'bottom') aligned.y = viewport.height - size.height - EDGE_MARGIN;
      return aligned;
    }

    /**
     * What a drop turns into: the snapped place, and whether it should shrink to a dot.
     *
     * Snapping is what "parked against the edge" looks like, so that is exactly when the
     * pill gets out of the way and becomes a dot; a drop in the middle stays open.
     *
     * @param {{ x: number, y: number }} place - released top-left.
     * @param {{ width: number, height: number }} size - measured pill size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @returns {{ place: { x: number, y: number, edge: string | null }, collapsed: boolean }} outcome.
     */
    function afterDrop(place, size, viewport, dotSize = size) {
      const snapped = snapToEdge(place, size, viewport);
      if (snapped.edge === null) return { place: snapped, collapsed: false };
      // The dot is smaller than the pill: re-flush it with the size it will actually have.
      return { place: alignToEdge(snapped, snapped.edge, dotSize, viewport), collapsed: true };
    }

    /**
     * The starting corner: bottom-right, above the composer.
     * @param {{ width: number, height: number }} size - pill size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @returns {{ x: number, y: number, edge: string }} the default place.
     */
    function defaultPlace(size, viewport) {
      return {
        x: viewport.width - size.width - EDGE_MARGIN,
        y: viewport.height - size.height - 96,
        edge: 'right',
      };
    }

    /**
     * Read the remembered placement.
     * @param {any} [storage] - localStorage-like object.
     * @returns {{ x: number, y: number, collapsed: boolean } | null} saved placement.
     */
    function loadPlacement(storage) {
      const scope = storage ?? defaultStorage();
      if (scope === undefined || scope === null || typeof scope.getItem !== 'function') return null;
      try {
        const parsed = JSON.parse(scope.getItem(STORE_KEY) ?? 'null');
        if (parsed === null || typeof parsed !== 'object') return null;
        if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
        return { x: Number(parsed.x), y: Number(parsed.y), collapsed: parsed.collapsed === true };
      } catch {
        return null;
      }
    }

    /**
     * Remember the placement.
     * @param {{ x: number, y: number, collapsed: boolean }} value - placement.
     * @param {any} [storage] - localStorage-like object.
     * @returns {void}
     */
    function savePlacement(value, storage) {
      const scope = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
      if (scope === undefined || scope === null || typeof scope.setItem !== 'function') return;
      try {
        scope.setItem(STORE_KEY, JSON.stringify({
          x: Math.round(value.x),
          y: Math.round(value.y),
          collapsed: value.collapsed === true,
        }));
      } catch {
        /* a blocked store only means the pill forgets where it was */
      }
    }

    /**
     * Where the panel opens, given where the pill sits.
     * @param {{ x: number, y: number, edge?: string | null }} place - pill place.
     * @param {{ width: number, height: number }} size - pill size.
     * @param {{ width: number, height: number }} viewport - window size.
     * @param {{ width: number, height: number }} panel - panel size.
     * @returns {{ style: Record<string, string> }} inline style tail for the panel.
     */
    function panelPlacement(place, size, viewport, panel) {
      const rightSide = place.edge === 'right' || place.x + size.width / 2 > viewport.width / 2;
      const style = rightSide
        ? { right: `${String(EDGE_MARGIN)}px`, left: 'auto' }
        : { left: `${String(EDGE_MARGIN)}px`, right: 'auto' };
      const below = place.y + size.height + EDGE_MARGIN;
      if (below + panel.height <= viewport.height - EDGE_MARGIN) {
        style.top = `${String(Math.round(below))}px`;
        style.bottom = 'auto';
      } else {
        style.bottom = `${String(Math.max(EDGE_MARGIN, Math.round(viewport.height - place.y + EDGE_MARGIN)))}px`;
        style.top = 'auto';
      }
      return { style };
    }

    /**
     * POST one action to the host and read the JSON answer.
     *
     * @param {string} action - action name.
     * @param {object} [args] - action arguments.
     * @returns {Promise<any>} the host's payload.
     */
    async function run(action, args) {
      const response = await fetch(RUN_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [CALLER_HEADER]: '1' },
        body: JSON.stringify({ action, args: args ?? {} }),
      });
      const text = await response.text();
      try {
        return JSON.parse(text);
      } catch {
        return { ok: false, why: `HTTP ${String(response.status)}: ${text.slice(0, 200)}` };
      }
    }

    /**
     * Read the fast health report.
     * @returns {Promise<any>} the host's payload.
     */
    async function health() {
      try {
        const response = await fetch(HEALTH_ROUTE);
        return await response.json();
      } catch (error) {
        return { ok: false, why: String(error?.message ?? error) };
      }
    }

    /**
     * One action button.
     * @param {object} props - label, onClick, disabled, tone.
     * @returns {any} the button.
     */
    function Btn(props) {
      return h(
        'button',
        {
          type: 'button',
          className: 'dshr-btn',
          'data-tone': props.tone,
          disabled: props.disabled === true,
          onClick: props.onClick,
        },
        props.label,
      );
    }

    /**
     * The rescue panel.
     *
     * Every field is read defensively: this component exists to work while other
     * things are broken, so a surprising payload must degrade to text, never throw.
     *
     * @returns {any} the panel.
     */
    function RescuePanel() {
      const [open, setOpen] = React.useState(false);
      /** The pill belongs to the session view only. */
      const [visible, setVisible] = React.useState(() => inSessionView());
      /** Placement, remembered between reloads. */
      const [place, setPlace] = React.useState(() => {
        const viewport = typeof window === 'undefined'
          ? { width: 1280, height: 800 }
          : { width: window.innerWidth, height: window.innerHeight };
        const saved = loadPlacement();
        const size = { width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height };
        return saved === null ? defaultPlace(size, viewport) : { ...clampPlace(saved, size, viewport), edge: null, collapsed: saved.collapsed };
      });
      const dragRef = React.useRef(null);
      const pillRef = React.useRef(null);
      const [dragging, setDragging] = React.useState(false);
      /** Measured pill size: the default is a guess and the guess left a gap on the right edge. */
      const [size, setSize] = React.useState({ width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height });

      // Measure after every shape change: expanded and collapsed are different sizes, and a
      // wrong width is exactly what keeps the pill from touching the right edge.
      React.useEffect(() => {
        const node = pillRef.current;
        if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return;
        const box = node.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          setSize((current) => (
            Math.abs(current.width - box.width) < 0.5 && Math.abs(current.height - box.height) < 0.5
              ? current
              : { width: Math.round(box.width), height: Math.round(box.height) }
          ));
        }
      }, [place.collapsed, visible]);

      // Keep the placement correct once the real size is known: a pill that claims an edge
      // must stay flush on that edge through a shape change, and everything else is clamped.
      React.useEffect(() => {
        if (typeof window === 'undefined') return;
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        setPlace((current) => {
          const next = current.edge
            ? alignToEdge(current, current.edge, size, viewport)
            : { ...clampPlace(current, size, viewport), edge: null };
          return { ...next, collapsed: current.collapsed === true };
        });
      }, [size, place.collapsed]);
      const [busy, setBusy] = React.useState('');
      const [history, setHistory] = React.useState(null);
      const [label, setLabel] = React.useState('');
      const [facts, setFacts] = React.useState(null);
      const [log, setLog] = React.useState('');
      const [state, setState] = React.useState('unknown');
      /** `null` until the first health answer says whether the kit is selected. */
      const [kitOn, setKitOn] = React.useState(null);

      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
        const sync = () => setVisible(inSessionView());
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(document.body, { childList: true, subtree: true });
        return () => observer.disconnect();
      }, []);

      // A resized window can leave the pill outside the visible area; keep it inside.
      React.useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onResize = () => {
          setPlace((current) => ({
            ...clampPlace(current, size, { width: window.innerWidth, height: window.innerHeight }),
            collapsed: current.collapsed === true,
          }));
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
      }, []);

      React.useEffect(() => {
        let alive = true;
        health().then((report) => {
          if (!alive) return;
          setFacts(report);
          setKitOn(report?.safeMode?.selected === true);
          setState(report?.ok === true ? 'ok' : report?.why === undefined ? 'bad' : 'error');
        }).catch(() => { if (alive) setState('error'); });
        return () => { alive = false; };
      }, []);

      /**
       * Refresh the health badge without opening the panel.
       * @returns {Promise<void>} done.
       */
      const refresh = async () => {
        const report = await health();
        setFacts(report);
        setKitOn(report?.safeMode?.selected === true);
        setState(report?.ok === true ? 'ok' : report?.why === undefined ? 'bad' : 'error');
        return report;
      };

      /**
       * Run one action, keeping the panel responsive and the result visible.
       * @param {string} action - action name.
       * @param {object} [args] - arguments.
       * @returns {Promise<void>} done.
       */
      const act = async (action, args) => {
        setBusy(action);
        try {
          const payload = await run(action, args);
          setLog(`${action} → ${JSON.stringify(payload, null, 2).slice(0, 4000)}`);
          if (action === 'backups' && Array.isArray(payload?.result)) setHistory(payload.result);
          if ((action === 'backup' || action === 'restore-backup') && history !== null) {
            const list = await run('backups');
            if (Array.isArray(list?.result)) setHistory(list.result);
          }
          await refresh();
        } catch (error) {
          setLog(`${action} → ${String(error?.message ?? error)}`);
        } finally {
          setBusy('');
        }
      };

      /**
       * Flip the kit selection.
       *
       * The switch moves first and is reconciled by the health answer, so the lever
       * never lags the click; a refused call snaps it back with the reason in the log.
       *
       * @param {boolean} next - whether the kit should stay selected.
       * @returns {Promise<void>} done.
       */
      const flip = async (next) => {
        setKitOn(next);
        await act(next ? 'safe-mode-on' : 'safe-mode-off');
      };

      const problems = Array.isArray(facts?.problems) ? facts.problems : [];
      const summary = facts === null
        ? '正在读取宿主状态…'
        : facts.ok === true
          ? '套件状态正常'
          : facts.why !== undefined
            ? `宿主路由不可达：${String(facts.why)}`
            : `${String(problems.length)} 个问题：\n${problems.map((problem) => `· ${String(problem)}`).join('\n')}`;

      if (!visible) return null;

      const viewport = typeof window === 'undefined'
        ? { width: 1280, height: 800 }
        : { width: window.innerWidth, height: window.innerHeight };
      const collapsed = place.collapsed === true;

      /**
       * Persist one placement and remember it.
       * @param {{ x: number, y: number, collapsed?: boolean, edge?: string | null }} value - placement.
       * @returns {void}
       */
      const commit = (value) => {
        const snapped = snapToEdge(value, size, viewport);
        const next = { ...snapped, collapsed: value.collapsed === true };
        setPlace(next);
        savePlacement(next);
      };

      /** Begin a drag: record the offset between the pointer and the pill. */
      const onPointerDown = (event) => {
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          /* capture is a nicety */
        }
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: place.x,
          originY: place.y,
          moved: false,
        };
      };

      /** Move the pill while the pointer is down; a short move stays a click. */
      const onPointerMove = (event) => {
        const drag = dragRef.current;
        if (drag === null || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
        drag.moved = true;
        setDragging(true);
        setPlace((current) => ({
          ...clampPlace({ x: drag.originX + dx, y: drag.originY + dy }, size, viewport),
          collapsed: current.collapsed === true,
        }));
      };

      /** Release: snap and persist, or treat it as a click. */
      const onPointerUp = (event) => {
        const drag = dragRef.current;
        dragRef.current = null;
        setDragging(false);
        try {
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        } catch {
          /* ignore */
        }
        if (drag === null || drag.moved !== true) {
          // A click on a dot opens it again; a click on the pill opens the panel.
          if (collapsed) {
            // Expanding again: keep it on its edge, flush with the wider pill.
            const expanded = place.edge
              ? alignToEdge(place, place.edge, size, viewport)
              : { ...place, edge: null };
            const next = { ...expanded, collapsed: false };
            setPlace(next);
            savePlacement(next);
            setOpen(true);
            void refresh();
            return;
          }
          setOpen((value) => !value);
          if (!open) void refresh();
          return;
        }
        // Parked against an edge is "out of the way": shrink to the dot right there.
        const outcome = afterDrop({ x: place.x, y: place.y }, size, viewport, DOT_SIZE);
        const next = { ...outcome.place, collapsed: outcome.collapsed };
        setPlace(next);
        savePlacement(next);
      };

      const toggleCollapsed = () => {
        const next = { ...place, collapsed: !collapsed };
        setPlace(next);
        savePlacement(next);
      };

      return h(
        React.Fragment,
        null,
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-pill',
            ref: pillRef,
            'data-state': state,
            'data-collapsed': collapsed ? 'true' : 'false',
            'data-edge': typeof place.edge === 'string' ? place.edge : '',
            'data-dragging': dragging ? 'true' : 'false',
            style: { left: `${String(place.x)}px`, top: `${String(place.y)}px`, right: 'auto', bottom: 'auto' },
            title: collapsed ? '套件兜底修复（点击展开）' : '套件兜底修复（拖动到边缘会自动收成小圆点）',
            onPointerDown,
            onPointerMove,
            onPointerUp,
            onPointerCancel: onPointerUp,
            onKeyDown: (event) => {
              if (event?.key !== 'Enter' && event?.key !== ' ') return;
              event.preventDefault?.();
              setOpen((value) => !value);
              if (!open) void refresh();
            },
          },
          collapsed ? '\u{1f527}' : '\u{1f527} 修复',
        ),
        open
          ? h(
            'div',
            {
              className: 'dshr-panel',
              role: 'dialog',
              'aria-label': '套件兜底修复',
              style: panelPlacement(place, size, viewport, { width: 460, height: 420 }).style,
            },
            h(
              'div',
              { className: 'dshr-head' },
              h('span', { className: 'dshr-title' }, '套件兜底修复'),
              h('button', {
                type: 'button',
                className: 'dshr-close',
                title: '收纳成小圆点（拖到边缘也会自动收纳）',
                onClick: () => { toggleCollapsed(); setOpen(false); },
              }, '–'),
              h('button', { type: 'button', className: 'dshr-close', onClick: () => setOpen(false) }, '×'),
            ),
            h(
              'div',
              { className: 'dshr-body' },
              h('div', { className: 'dshr-status', 'data-ok': String(facts?.ok === true) }, summary),
              h(
                'div',
                { className: 'dshr-facts' },
                [
                  facts?.target === undefined ? '' : `target  ${String(facts.target)}`,
                  facts?.name === undefined ? '' : `package ${String(facts.name)} ${String(facts.version ?? '')}`,
                  facts?.head === undefined ? '' : `git     ${String(facts.head)}${(facts.dirty ?? []).length > 0 ? `（未提交 ${String((facts.dirty ?? []).length)} 个文件）` : ''}`,
                ].filter(Boolean).join('\n'),
              ),
              h(
                'div',
                { className: 'dshr-actions' },
                h(Btn, { label: busy === 'diagnose' ? '诊断中…' : '诊断', disabled: busy !== '', onClick: () => void act('diagnose') }),
                h(Btn, { label: busy === 'fix-encoding' ? '处理中…' : '去 BOM', disabled: busy !== '', tone: 'warn', onClick: () => void act('fix-encoding') }),
                h(Btn, { label: busy === 'restore-files' ? '还原中…' : '丢弃改动', disabled: busy !== '', tone: 'danger', onClick: () => void act('restore-files') }),
              ),
              // Backup and its history are one row: a name is optional, the history is
              // the point — every set is restorable in one click.
              h(
                'div',
                { className: 'dshr-backupRow' },
                h('input', {
                  className: 'dshr-input',
                  placeholder: '备份备注（可空，如：改 persona 前）',
                  value: label,
                  maxLength: 40,
                  disabled: busy !== '',
                  onChange: (event) => setLabel(String(event?.target?.value ?? '')),
                }),
                h(Btn, { label: busy === 'backup' ? '备份中…' : '备份', disabled: busy !== '', onClick: () => void act('backup', { label }) }),
                h(Btn, { label: busy === 'backups' ? '读取中…' : '备份历史', disabled: busy !== '', onClick: () => void act('backups') }),
              ),
              history !== null && history.length > 0
                ? h(
                  'div',
                  { className: 'dshr-actions' },
                  history.slice(0, 5).map((entry) => h(Btn, {
                    key: String(entry.path),
                    label: `还原 ${String(entry.at)}${entry.label === '' ? '' : ` · ${String(entry.label)}`}（${String(entry.files)} 个文件${(entry.profileFiles ?? []).length === 0 ? '' : ` + profile ${String((entry.profileFiles ?? []).length)}`}）`,
                    disabled: busy !== '',
                    tone: 'warn',
                    onClick: () => void act('restore-backup', { path: entry.path }),
                  })),
                )
                : null,
              history !== null && history.length === 0
                ? h('div', { className: 'dshr-state' }, '还没有备份；点「备份」建第一份')
                : null,
              // Safe mode is a state, not two commands: one lever, on = the kit stays
              // selected, off = the profile drops it on the next start.
              h(
                'div',
                { className: 'dshr-switchRow', title: '拉杆关掉后，套件从 profile 的组合包选择里移除，重启生效；套件当前运行不受影响' },
                h('span', { className: 'dshr-switchLabel' }, '套件启用'),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'switch',
                    'aria-checked': kitOn === true ? 'true' : 'false',
                    'aria-label': '套件启用（关闭即安全模式）',
                    className: 'dshr-switch',
                    'data-on': kitOn === true ? 'true' : 'false',
                    disabled: busy !== '' || facts?.safeMode?.available === false,
                    onClick: () => void flip(kitOn !== true),
                  },
                  h('span', { className: 'dshr-knob', 'aria-hidden': 'true' }),
                ),
                h(
                  'span',
                  { className: 'dshr-state' },
                  facts?.safeMode?.available === false
                    ? 'profile 未知'
                    : kitOn === null ? '读取中…' : kitOn ? '已启用' : '已关闭（安全模式）',
                ),
              ),
              facts?.safeMode?.available === false
                ? h('div', { className: 'dshr-state', title: String(facts?.safeMode?.error ?? '') }, `安全模式不可用：${String(facts?.safeMode?.error ?? '未能定位 profile 目录')}`)
                : null,
              log === '' ? null : h('div', { className: 'dshr-log' }, log),
              h(
                'div',
                { className: 'dshr-facts' },
                '备份含套件整棵树 + profile 的 package.json 与 patch（不含 node_modules / .git）。还原前会先自动备份当前状态；套件启用拉杆与还原都重启后生效，客户端改动刷新页面生效。',
              ),
            ),
          )
          : null,
      );
    }

    /**
     * Mount the browser half.
     * @param {any} ctx - client plugin context.
     * @returns {void}
     */
    function apply(ctx) {
      installCss();
      ctx.slots.inject(SLOT, () =>
        ctx.slots.register({ name: SLOT, id: 'dsh-repair', order: 50, label: '套件兜底修复' }, RescuePanel),
      );
      // One line to the host's debug log: it is the only way to tell "the panel is
      // broken" from "the page was never reloaded" without a console.
      try {
        void fetch(RUN_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [CALLER_HEADER]: '1' },
          body: JSON.stringify({ action: 'client-ping', args: { href: typeof location === 'undefined' ? '' : location.href, ui: 4 } }),
        }).catch(() => {});
      } catch {
        /* diagnostics are best-effort */
      }
    }

    exports.apply = apply;
    exports.inject = ['slots'];
    exports.inSessionView = inSessionView;
    exports.clampPlace = clampPlace;
    exports.snapToEdge = snapToEdge;
    exports.defaultPlace = defaultPlace;
    exports.loadPlacement = loadPlacement;
    exports.savePlacement = savePlacement;
    exports.panelPlacement = panelPlacement;
    exports.afterDrop = afterDrop;
    exports.alignToEdge = alignToEdge;
    exports.DOT_SIZE = DOT_SIZE;
    exports.EDGE_MARGIN = EDGE_MARGIN;
    exports.SNAP_DISTANCE = SNAP_DISTANCE;
    exports.DRAG_THRESHOLD = DRAG_THRESHOLD;
    exports.STORE_KEY = STORE_KEY;
    exports.RescuePanel = RescuePanel;
    return module.exports;
  },
});
