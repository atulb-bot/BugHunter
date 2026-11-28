# Phase 1.4 - brittle CSS selectors

Every class-based selector left in `pages/` / `utils/` (tests/imported not counted). Each one is a FALLBACK behind a
role / label selector that is tried first, so a style change on FlexiFunnels breaks only the fallback path.
None was replaced blindly: a replacement must be checked on the live screen (a read-only explore with
`npm run agent:explore`, or a codegen recording) so it matches the same single element.

| Where | Selector | Used for | Tried first | Status |
|---|---|---|---|---|
| pages/AffiliatePage.ts:166, :201 | `.flex.items-start > svg` | pencil icon on the OLD affiliate commission / options screens | `main` button **Edit** / **Set Affiliate Commission** / **Set Affiliate Options** (current screens, verified 2026-11-28) | keep: the old screen no longer exists on the app, nothing to verify against; remove when no account shows it |
| pages/FlexiViralPage.ts:77 | `.grid.grid-cols-4 > div:nth-child(4)` | opens the time-zone panel of a contest | `getByLabel(/Choose the appropriate time/)` | to verify on FlexiViral (contest create, step "Dates") - then use the panel's button role/name |
| pages/FlexiViralPage.ts:192 | `.cursor-pointer > .text-gray-500 > svg` | expands a contest row so "Visit" shows | `getByRole('link', { name: 'Visit' })` | to verify on FlexiViral contest list |
| pages/FunnelBuilderPage.ts:724 | `.w-8.h-8.flex.items-center.justify-center.rounded-md` | the step's round "unlock" icon (only after an OTO node) | the product picker itself (`stepProductTrigger`) | to verify in the funnel builder after an OTO step (needs a funnel build) |
| pages/MembershipPage.ts:1359, utils/stripe-checkout.ts:81 | `.form-check` (+ radio, not terms / gateway) | the plan choice on the public checkout | - (Bootstrap class of the public checkout) | stable in practice (checkout template class, filtered by a real radio); replace with `getByRole('radio')` + label once verified on a checkout with several plans |

How to verify one: `npm run agent:explore -- --profile test --path <screen> --name <x>` writes every button / field
of the screen with a ready locator to `agent-reports/explore/<x>.md`; pick the one for the same element and check that
`locator.count()` is 1 on that screen.
