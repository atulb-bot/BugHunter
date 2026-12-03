import { test } from '@playwright/test';

/**
 * Environment settings for ONE spec file only. Writing `process.env.X = ...` at the top of a spec runs when Playwright
 * LOADS the file - and in a full-suite run every file is loaded first, so the value leaked into every other test.
 * This sets them before the file's tests and puts the old values back after them.
 *
 *   useEnv({ PRODUCT_MULTICURRENCY: '1', CHECKOUT_CURRENCY: process.env.CHECKOUT_CURRENCY || 'USD' });
 */
export function useEnv(vars: Record<string, string | undefined>): void {
  const saved: Record<string, string | undefined> = {};
  test.beforeAll(() => {
    for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; if (v !== undefined) process.env[k] = v; }
  });
  test.afterAll(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
}
