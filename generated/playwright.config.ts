/**
 * Playwright config for GENERATED specs only (written by `npm run agent:generate`, waiting for human review).
 * The main suite (playwright.config.ts -> testDir ./tests) never picks these up.
 *   npx playwright test -c generated/playwright.config.ts generated/<file>.spec.ts --headed
 * Once a spec is reviewed and fixed, MOVE it to tests/ (and add an npm script + a dashboard card) - that is the
 * only way it joins the suite.
 */
import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  // keep generated runs' output apart from the main suite's
  outputDir: '../test-results/generated',
  reporter: [['list'], ['../utils/run-mode-reporter.ts']],
});
