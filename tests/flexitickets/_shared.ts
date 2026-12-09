import { Page } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { TestContext } from '../../utils/test-context';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { generateRandomLetters } from '../../utils/helpers';

/** Log in to FlexiFunnels and launch FlexiTickets from Apps (Test account: FF_ACCOUNT=test). */
export async function openFlexiTickets(page: Page): Promise<FlexiTicketsPage> {
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin();
  await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  return FlexiTicketsPage.launch(page);
}

/** Run id used in every name this suite creates ("QA BH <id> ..."), so cleanup can find them. */
export const RUN = generateRandomLetters(5);
export const qaName = (what: string) => `QA BH ${RUN} ${what}`;
export const qaEmail = (n: number | string = 1) => `qa+bh-${RUN.toLowerCase()}-${n}@example.com`;
