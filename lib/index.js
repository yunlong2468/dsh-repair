/**
 * The rescue bundle's host half.
 *
 * One row, one route set, **no imports outside node builtins and this package**.
 * That constraint is the feature: this plugin exists for the case where the strict
 * kit cannot load, so it must not share the kit's dependencies, its client bundle,
 * or its failure modes. Nothing here touches `@deepseek-ai/*`.
 *
 * Two surfaces, because two failures exist:
 *
 *   - the model and a person can call the HTTP routes while DSH is running;
 *   - `bin/kit-repair.mjs` does the same work when DSH itself will not start.
 *
 * Routes (local app only, and every mutating call requires `x-dsh-repair: 1`, which
 * a cross-site form cannot set):
 *
 *   GET  /dsh-repair/health              fast report, no writes
 *   POST /dsh-repair/run  {action,args}  diagnose | fix-encoding | snapshot |
 *                                        snapshots | restore-snapshot |
 *                                        restore-files | safe-mode-on | safe-mode-off
 *
 * @module @local/dsh-repair
 */

import { homedir } from 'node:os';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  bundleState,
  defaultTarget,
  diagnose,
  fixEncoding,
  listSnapshots,
  restoreFiles,
  restoreSnapshot,
  safeMode,
  snapshot,
} from './core.js';

/** Cordis plugin name. */
export const name = 'dsh-repair';

/** Route prefix, outside `/api` for the same reason the kit's routes are. */
const PREFIX = '/dsh-repair';

/** Header a mutating call must carry. */
const CALLER_HEADER = 'x-dsh-repair';

/** Bundle this rescue is about, unless configured otherwise. */
const DEFAULT_BUNDLE = '@local/dsh-kit';

/**
 * Mount the rescue routes.
 *
 * @param {any} ctx - host plugin context.
 * @param {any} [rawConfig] - row config: `target`, `profile`, `snapshots`, `bundle`.
 * @returns {void}
 */
export function apply(ctx, rawConfig) {
  const config = rawConfig !== null && typeof rawConfig === 'object' ? rawConfig : {};
  const target = typeof config.target === 'string' && config.target !== '' ? config.target : defaultTarget();
  const configuredProfile = typeof config.profile === 'string' && config.profile !== '' ? config.profile : undefined;
  /**
   * The running profile's directory.
   *
   * `process.env.DSH_PROFILE_DIR` is set for the launcher's children, not inside the
   * app process — the first version of this plugin relied on it and every safe-mode
   * call failed with "no profile directory". The launcher's own data-only service,
   * `profileContext`, is the authoritative source while DSH is running.
   *
   * @returns {string} the directory, or '' when none can be resolved.
   */
  const profileOf = () => {
    if (configuredProfile !== undefined) return configuredProfile;
    try {
      const context = ctx.get?.('profileContext');
      if (typeof context?.dir === 'string' && context.dir !== '') return context.dir;
    } catch {
      /* fall through to the environment */
    }
    return process.env.DSH_PROFILE_DIR ?? '';
  };
  const snapshotRoot = typeof config.snapshots === 'string' && config.snapshots !== ''
    ? config.snapshots
    : join(homedir(), '.dsh', 'kit-snapshots');
  const bundle = typeof config.bundle === 'string' && config.bundle !== '' ? config.bundle : DEFAULT_BUNDLE;

  /**
   * Run one named action.
   * @param {string} action - action name.
   * @param {any} args - action arguments.
   * @returns {any} the result.
   */
  const perform = (action, args) => {
    switch (action) {
      case 'diagnose':
        return diagnose(target, { syntax: args?.syntax !== false, git: args?.git !== false });
      case 'fix-encoding':
        return fixEncoding(target);
      case 'snapshot':
        return snapshot(target, snapshotRoot);
      case 'snapshots':
        return listSnapshots(snapshotRoot);
      case 'restore-snapshot': {
        if (typeof args?.path !== 'string' || args.path === '') throw new Error('restore-snapshot needs args.path');
        return restoreSnapshot(target, args.path, snapshotRoot);
      }
      case 'restore-files':
        return restoreFiles(target, Array.isArray(args?.files) ? args.files : undefined);
      case 'safe-mode-on':
      case 'safe-mode-off': {
        const profile = profileOf();
        if (profile === '') {
          throw new Error('no profile directory: set config.profile, or run inside a launcher that provides profileContext');
        }
        return safeMode(profile, bundle, action === 'safe-mode-on');
      }
      case 'client-ping': {
        // Proof that the browser half actually mounted, and which build of it. Without
        // it, "the panel is missing" and "the page never reloaded" look identical from
        // the host side.
        const line = `${JSON.stringify({
          at: Date.now(),
          href: String(args?.href ?? ''),
          ui: Number.isSafeInteger(args?.ui) ? args.ui : null,
        })}\n`;
        appendFileSync(new URL('../debug.log', import.meta.url), line);
        return { recorded: true };
      }
      default:
        throw new Error(`unknown action: ${String(action)}`);
    }
  };

  ctx.inject?.(['webServer'], (webCtx) => {
    const webServer = webCtx.webServer ?? webCtx.get?.('webServer');
    if (webServer === undefined) return;
    /** @type {any} */
    const server = webServer;

    /** @param {any} res - response. @param {number} status - code. @param {any} payload - JSON body. */
    const reply = (res, status, payload) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'x-dsh-repair,content-type',
      });
      res.end(JSON.stringify(payload));
    };

    webCtx.effect(
      () => server.register({
        kind: 'exact',
        path: `${PREFIX}/health`,
        auth: 'anonymous',
        handler: (req, res) => {
          try {
            const profile = profileOf();
            const report = diagnose(target, { syntax: false, git: true });
            reply(res, 200, {
              ok: report.ok,
              target: report.target,
              problems: report.problems,
              head: report.git.head,
              dirty: report.git.dirty,
              name: report.manifest.name,
              version: report.manifest.version,
              // The switch on the panel reads its position from here, so it is the
              // file's current truth rather than whatever the page last saw.
              safeMode: { ...bundleState(profile, bundle), dir: profile },
            });
          } catch (error) {
            reply(res, 500, { ok: false, why: String(error?.message ?? error) });
          }
        },
      }),
      'dsh-repair: health route',
    );

    webCtx.effect(
      () => server.register({
        kind: 'exact',
        path: `${PREFIX}/run`,
        auth: 'anonymous',
        handler: (req, res) => {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            if (req.headers?.[CALLER_HEADER] !== '1') {
              reply(res, 403, { ok: false, why: `missing ${CALLER_HEADER}` });
              return;
            }
            let payload;
            try {
              payload = body.trim() === '' ? {} : JSON.parse(body);
            } catch (error) {
              reply(res, 400, { ok: false, why: `invalid JSON body: ${String(error?.message ?? error)}` });
              return;
            }
            void (async () => {
              try {
                const result = perform(payload.action, payload.args ?? {});
                reply(res, 200, { ok: true, action: payload.action, target, result });
              } catch (error) {
                reply(res, 500, { ok: false, action: payload?.action, why: String(error?.message ?? error) });
              }
            })();
          });
        },
      }),
      'dsh-repair: action route',
    );

    ctx.logger?.info?.(`dsh-repair: rescue routes mounted for ${target}`);
  });

  // A missing target is worth one line at activation, not a crash: the bundle has to
  // stay mounted so a person can still fix a path problem through the routes.
  if (!existsSync(target)) {
    ctx.logger?.warn?.(`dsh-repair: target does not exist yet: ${target}`);
  }
}
