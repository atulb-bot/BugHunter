# Writing and importing your own scripts

## The quickest way: record, paste, run
1. In the VS Code terminal: `npx playwright codegen https://app.flexifunnels.com/login`
2. Click through what you want to test. Copy the code from the recorder window.
3. Dashboard → **Custom Scripts** → paste it in the box (or drop a `.spec.ts` file) → give it a file name and a title.
4. Press **Check**. It compiles the script and lists its tests, without running anything.
5. Press **Save & run**. It is saved in `tests/imported/` and listed under **Imported** in Run Tests and Test Cases.

## Make a recording reliable (2 minutes)
- **Login:** replace the recorded email/password typing with the shared login:
  ```ts
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin();
  await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); // from my-details.json
  ```
- **Duplicate clicks:** remove duplicate clicks and typo corrections from the recording.
- **Steps on the dashboard:** wrap groups of clicks in `flow.step('Name', async () => { ... })`.
- **Asking for help:** where a step can get stuck, use `waitForManualStep(page, 'What', 'How to do it by hand')`.
- **The result:** end with `flow.completed({...})` and `keepBrowserOpenIfSingleRun(page)`.
- **Imports:** paths start with `../../` (`../../pages/LoginPage`), because the file lives in `tests/imported/`.

## Examples in this folder
| File | What it shows |
|---|---|
| `01-smoke-login-projects.spec.ts` | Smallest useful script: login, open Projects, check a button. |
| `02-from-codegen-recording.spec.ts` | A codegen recording cleaned up: shared login, steps, a manual-help fallback. |
| `03-check-a-live-page.spec.ts` | No login, read-only: check a live page's headline and CTA. |

Try one: Custom Scripts → drop the file → **Check** → **Save & run**.

## Useful helpers you can import
| Import | Use |
|---|---|
| `LoginPage` (`../../pages/LoginPage`) | Log in with your account |
| `AppsPage` (`../../pages/AppsPage`) | `await new AppsPage(page).launchApp('FlexiProof')` opens any app |
| `FunnelBuilderPage`, `ProductsPage`, `ProjectsPage`, `PaymentPage` | The same building blocks the built-in flows use |
| `FlowReporter` (`../../utils/flow-reporter`) | Steps and results on the dashboard |
| `waitForManualStep` (`../../utils/manual-assist`) | Pause for a manual step, then continue |
| `testEmail()` / `ME` (`../../utils/my-details`) | Your test email (+aliases), name, phone |
| `keepBrowserOpenIfSingleRun` (`../../utils/free-trial-runner`) | Keep the last page open at the end |
