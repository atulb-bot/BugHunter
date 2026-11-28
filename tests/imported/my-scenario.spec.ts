
import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

const PRODUCT_NAME = 'QA DISHvf FE';

function randomBumpName() {
  return `AutoBump_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

test('Add bump offer with random name and price 10', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);

  const flow = new FlowReporter('Add random bump offer', 4);
  const bumpName = randomBumpName();
  const bumpPrice = '10';

  await flow.step('Log in', async () => {
    const login = new LoginPage(
      page,
      new TestContext('regular')
    );

    await login.openLogin();
    await login.login(
      TEST_CREDENTIALS.email,
      TEST_CREDENTIALS.password
    );
  });

  await flow.step('Open existing product', async () => {
    await page.getByRole('link', { name: 'Products' }).click();

    const search = page.getByRole('textbox', {
      name: 'Search by product name',
    });

    await expect(search).toBeVisible({ timeout: 30000 });
    await search.fill(PRODUCT_NAME);

    await page.getByRole('button', {
      name: 'Search',
      exact: true,
    }).click();

    const edit = page.getByRole('button', {
      name: 'Edit',
      exact: true,
    }).first();

    await expect(edit).toBeVisible({ timeout: 30000 });
    await edit.click();

    await page.getByRole('button', {
      name: 'Bump',
      exact: true,
    }).click();
  });

  await flow.step('Enter random bump name and price', async () => {
    const enabled = page.getByRole('checkbox', {
      name: 'Enable Bump Offers Show bump',
    });

    await expect(enabled).toBeVisible();

    if (!(await enabled.isChecked())) {
      await enabled.check();
    }

    await page.getByRole('button', {
      name: 'Add Bump',
      exact: true,
    }).click();

    const dialog = page.getByRole('dialog', {
      name: 'Create Bump Offer',
    });

    await expect(dialog).toBeVisible({ timeout: 15000 });

    // Use the exact textbox selectors from your recording.
    const nameInput = dialog.getByRole('textbox', {
      name: 'Enter Bump product name',
    });

    const priceInput = dialog.getByRole('spinbutton', {
      name: 'Price in (₹)',
    });

    await expect(nameInput).toBeVisible();
    await nameInput.fill(bumpName);
    await expect(nameInput).toHaveValue(bumpName);

    await expect(priceInput).toBeVisible();
    await priceInput.fill(bumpPrice);
    await expect(priceInput).toHaveValue(bumpPrice);

    // Ensure the delivery option is NO Delivery.
    const delivery = dialog.getByRole('listbox', {
      name: 'NO Delivery',
    });

    if (await delivery.isVisible().catch(() => false)) {
      await delivery.click();

      await page.getByRole('option', {
        name: 'NO Delivery',
        exact: true,
      }).click();
    }

    // Verify the values remain populated before proceeding.
    console.log('Bump name:', await nameInput.inputValue());
    console.log('Bump price:', await priceInput.inputValue());

    await expect(nameInput).toHaveValue(bumpName);
    await expect(priceInput).toHaveValue(bumpPrice);

    const next = dialog.getByRole('button', {
      name: 'Next',
      exact: true,
    });

    await expect(next).toBeVisible();
    await expect(next).toBeEnabled();
    await next.click();

    // If the form doesn't advance, fail with a diagnostic screenshot.
    const save = dialog.getByRole('button', {
      name: 'Save',
      exact: true,
    });

    try {
      await expect(save).toBeVisible({ timeout: 10000 });
    } catch (error) {
      console.log('Dialog contents:', await dialog.innerText());

      await page.screenshot({
        path: 'bump-form-blocked.png',
        fullPage: false,
      });

      throw error;
    }

    await save.click();
    await expect(dialog).toBeHidden({ timeout: 20000 });
  });

  await flow.step('Verify bump section', async () => {
    await expect(
      page.getByRole('button', {
        name: 'Add Bump',
        exact: true,
      })
    ).toBeVisible({ timeout: 20000 });

    console.log('Created bump:', bumpName);
    console.log('Configured price: ₹10');
  });

  flow.completed({
    Page: page.url(),
    BumpName: bumpName,
    Price: bumpPrice,
  });

  await keepBrowserOpenIfSingleRun(page);
});