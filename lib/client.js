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
`;

    /** Install the stylesheet once per document. */
    function installCss() {
      if (typeof document === 'undefined' || document.querySelector('style[data-plugin="dsh-repair"]') !== null) return;
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-repair';
      tag.textContent = CSS;
      document.head.appendChild(tag);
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
      const [busy, setBusy] = React.useState('');
      const [snapshot, setSnapshot] = React.useState(null);
      const [facts, setFacts] = React.useState(null);
      const [log, setLog] = React.useState('');
      const [state, setState] = React.useState('unknown');

      React.useEffect(() => {
        let alive = true;
        health().then((report) => {
          if (!alive) return;
          setFacts(report);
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
          if (action === 'snapshots' && Array.isArray(payload?.result)) setSnapshot(payload.result);
          await refresh();
        } catch (error) {
          setLog(`${action} → ${String(error?.message ?? error)}`);
        } finally {
          setBusy('');
        }
      };

      const problems = Array.isArray(facts?.problems) ? facts.problems : [];
      const summary = facts === null
        ? '正在读取宿主状态…'
        : facts.ok === true
          ? '套件状态正常'
          : facts.why !== undefined
            ? `宿主路由不可达：${String(facts.why)}`
            : `${String(problems.length)} 个问题：\n${problems.map((problem) => `· ${String(problem)}`).join('\n')}`;

      return h(
        React.Fragment,
        null,
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-pill',
            'data-state': state,
            title: '套件兜底修复（dsh-repair）',
            onClick: () => { setOpen((value) => !value); if (!open) void refresh(); },
          },
          '⇧ 修复',
        ),
        open
          ? h(
            'div',
            { className: 'dshr-panel', role: 'dialog', 'aria-label': '套件兜底修复' },
            h(
              'div',
              { className: 'dshr-head' },
              h('span', { className: 'dshr-title' }, '套件兜底修复'),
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
                h(Btn, { label: busy === 'snapshot' ? '存档中…' : '快照', disabled: busy !== '', onClick: () => void act('snapshot') }),
                h(Btn, { label: '快照列表', disabled: busy !== '', onClick: () => void act('snapshots') }),
                h(Btn, { label: busy === 'restore-files' ? '还原中…' : '丢弃改动', disabled: busy !== '', tone: 'danger', onClick: () => void act('restore-files') }),
                h(Btn, { label: '安全模式：关套件', disabled: busy !== '', tone: 'danger', onClick: () => void act('safe-mode-off') }),
                h(Btn, { label: '安全模式：开套件', disabled: busy !== '', onClick: () => void act('safe-mode-on') }),
              ),
              snapshot !== null && snapshot.length > 0
                ? h(
                  'div',
                  { className: 'dshr-actions' },
                  snapshot.slice(0, 4).map((entry) => h(Btn, {
                    key: String(entry.path),
                    label: `还原 ${String(entry.at)}（${String(entry.files)} 个文件）`,
                    disabled: busy !== '',
                    tone: 'warn',
                    onClick: () => void act('restore-snapshot', { path: entry.path }),
                  })),
                )
                : null,
              log === '' ? null : h('div', { className: 'dshr-log' }, log),
              h(
                'div',
                { className: 'dshr-facts' },
                '改文件后刷新页面；安全模式与还原快照在重启后生效。',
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
          body: JSON.stringify({ action: 'client-ping', args: { href: typeof location === 'undefined' ? '' : location.href } }),
        }).catch(() => {});
      } catch {
        /* diagnostics are best-effort */
      }
    }

    exports.apply = apply;
    exports.inject = ['slots'];
    exports.RescuePanel = RescuePanel;
    return module.exports;
  },
});
