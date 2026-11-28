import { Locator } from '@playwright/test';

/**
 * Real, bounded visibility check. Use this instead of `isVisible({ timeout })`, which ignores its timeout
 * and checks only once. Resolves true as soon as the locator is visible, false after `ms` without throwing.
 */
export const seen = (l: Locator, ms: number): Promise<boolean> =>
  l.waitFor({ state: 'visible', timeout: ms }).then(() => true).catch(() => false);
