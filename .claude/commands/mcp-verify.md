---
description: Run the backend (MCP) checks for a test run - read-only - and save the result for agent:triage
argument-hint: <run id>
model: sonnet
---
Run the backend checks for test run `$ARGUMENTS` through the FlexiFunnels / FlexiMembership MCP connectors. READ-ONLY.

1. If `agent-reports/mcp-state/$ARGUMENTS.request.json` does not exist, run `npm run agent:verify -- --run $ARGUMENTS` first.
2. Read the request file. **Account check first:** call `get_account_settings`. If the signed-in account is not the
   request's `expectedAccountEmail` (the account the run used - a white-label run's data lives on the client's account),
   do not run the checks: mark them all `error` with "connector signed in to a different account than the run used".
   Then, for every entry in `checks`, call the named MCP tool **read-only** (only `get_*` / `list_*` tools -
   never a tool that creates, changes, publishes or disables anything). Read each tool's input schema and pass the
   arguments it needs (the `args` in the request are a hint). Page through results if the item is not on the first page.
3. A check is `ok` when every string in its `expect` is found in the tool's answer, `missing` when none is,
   `mismatch` when only some are (say which value differs), `error` when the tool failed.
4. If a connector is not signed in / not available, mark its checks `error` with that reason - do not guess.
5. Write the result to the `resultFile` named in the request, in the `resultShape` given there (`mode: "agent"`),
   and also a short `agent-reports/mcp-state/$ARGUMENTS.md` with one line per check (✅ ok / ❌ missing or mismatch / ⚠️ error).
6. Reply with that list and, for any ❌, suggest running `npm run agent:triage -- --run $ARGUMENTS`
   (a backend mismatch makes its draft bug "MCP Issues").

Never print or store access tokens. Never touch accounts other than the one the connector is signed in to.
