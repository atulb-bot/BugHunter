---
description: Create test data for a flow through the FlexiFunnels MCP (Test account only, guarded)
argument-hint: <plan id>
---
Create the test data of setup plan `$ARGUMENTS` through the FlexiFunnels / FlexiMembership MCP connectors.

1. If `agent-reports/mcp-state/setup-$ARGUMENTS.request.json` does not exist, run `npm run agent:setup -- --plan $ARGUMENTS` first.
2. Read the request. **Guard:** call `get_account_settings` first. Continue ONLY if the signed-in account's email is the
   request's `expectedAccountEmail` (the `writeProfile` account, normally the Test account). Otherwise stop, create
   nothing, and tell me which account the connector is signed in to.
3. Follow the FlexiFunnels connector's own rules: it previews first and applies only when resent with `confirm_edit=true`.
   Show me the preview in one plain sentence and wait for my "yes" before confirming each change.
4. Create exactly the `steps` in the request, with exactly those names (they start with "QA MCP" so the cleanup flow
   `npm run maint:cleanup-find` / `maint:cleanup-delete` removes them later - the MCP has no delete tools).
   Read each tool's input schema and map the values; do not add anything that is not in the plan.
5. Append each created item to `agent-reports/mcp-state/created.json` (`{ at, plan, what, server, tool, output }`) and
   write the `resultFile` (`{ plan, name, outputs: { ENV_NAME: value }, at }`) using the `output` entries of the steps.
6. Reply with what was created and the values to give the flow (dashboard field or env var), e.g. `QA_PROJECT_NAME="..."`.

Test environment only: never create or change data on any other account. Never print or store access tokens.
