import { Logger } from './logger';

/**
 * A step the flow normally needs, kept best-effort (behaviour unchanged) but NOT silent any more:
 *   await btn.click().catch(softFail('ProductsPage.ts:812 click "Save"'));
 * logs "⚠ [SKIPPED] <where>: <reason>" into the run log / dashboard, so a skipped required step is visible.
 * Phase 1.3 of the reliability work: each one can later become a hard failure once a live run shows it is required.
 * (Truly optional actions - Escape, closing a tab, scrolling, screenshots - keep .catch(() => {}).)
 */
export const softFail = (where: string) => {
  // the REAL file:line of the call (the numbers typed into the labels went stale as files changed)
  const at = callSite();
  const label = where.replace(/^([\w.-]+\.(?:ts|mts|js)):\d+\s*/, '').trim();
  return (e: unknown): void => {
    const msg = String((e as Error)?.message ?? e).split('\n')[0].slice(0, 180);
    Logger.warn('SKIPPED', `${at || where.split(' ')[0]} ${label}: ${msg}`);
  };
};

function callSite(): string {
  const lines = (new Error().stack || '').split('\n').slice(1);
  for (const l of lines) {
    if (/[\\/]soft\.(ts|js)/.test(l) || !/\.(ts|mts|js):\d+/.test(l)) continue;
    const m = l.match(/([^\\/():\s]+\.(?:ts|mts|js)):(\d+)/);
    if (m) return `${m[1]}:${m[2]}`;
  }
  return '';
}
