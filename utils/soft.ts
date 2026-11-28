import { Logger } from './logger';

/**
 * A step the flow normally needs, kept best-effort (behaviour unchanged) but NOT silent any more:
 *   await btn.click().catch(softFail('ProductsPage.ts:812 click "Save"'));
 * logs "⚠ [SKIPPED] <where>: <reason>" into the run log / dashboard, so a skipped required step is visible.
 * Phase 1.3 of the reliability work: each one can later become a hard failure once a live run shows it is required.
 * (Truly optional actions - Escape, closing a tab, scrolling, screenshots - keep .catch(() => {}).)
 */
export const softFail = (where: string) => (e: unknown): void => {
  const msg = String((e as Error)?.message ?? e).split('\n')[0].slice(0, 180);
  Logger.warn('SKIPPED', `${where}: ${msg}`);
};
