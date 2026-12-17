# Jira #173 Phase 3A — local remediation

## Publication decision

NO-GO pending #1177 integration and disposition of the two baseline test failures. The local integration candidate is available for owner review. No branch was pushed.

## Verified remote state

GitHub Git refs and the PR API both report main at `35f8c18f2663d94f158b5b60d76939db1887521a`. PR #1177 is open, unmerged and has head `bdfcc83c820ef6f3ed133176763110b137b322c0`. Its safeguards and five migration files are absent from main. Production migration application was not checked because no production SQL access was authorized.

The isolated branch `codex/jira173-phase3a-remediation` is a stacked integration candidate. It starts from the unchanged #1177 head, incorporates the main marketing changes by a local cherry-pick, and reapplies Phase 3. It is not based on a merged #1177 main. Publishing it now would include #1177 history and its migrations. Reconcile onto actual main after the PR merges.

## Conflict resolution and safeguards

The job detail conflict was resolved from the #1177 version. Only theme imports, style hooks and text colors changed in that file. The completion gate, primary-assignment checks, equipment verification sheet, request idempotency, explicit charge choice and guarded status transitions remain in place. The equipment sheet receives theme colors only.

The migration files, relevant server APIs, shared financial and inventory logic, completion service and notification dispatch match the #1177 head. No migration was run or modified during remediation.

## Navigation

The previous shell kept a separate selection that did not observe changes on More. The new navigation controller is the single owner of validated workspace and experience state. It refreshes membership on selection, cancels and removes tenant queries, rejects superseded responses, persists the selection in order, and drives the shell and workspace header. Switching from More resets to the authorized home. Notification resolvers use the same controller before opening their destinations.

The controller tests cover A to B and back, both experience directions, selection from More, pending tenant requests, different permissions, revoked access, notifications, restart, sign-out and account changes. The tests use a real React Query client for cancellation and cache isolation.

## Validation

- Original 45 focused tests passed.
- Additional focused suite passed 40 tests, including 9 navigation transition tests and 5 guarded completion tests.
- Mobile TypeScript passed.
- Focused lint has 0 errors and 15 warnings. All 15 match baseline rule and message, with 0 new warnings.
- Two additional source-contract tests fail identically on the untouched #1177 head and the candidate. They expect the older rental creation RPC and the older setup-read variable. These remain unresolved baseline failures.
- No migration-executing SQL tests were run. Physical and simulator acceptance remain pending.

## Preview cost protection

The only Vercel configuration change adds the exact new branch to the existing disabled deployment map. Production and cron configuration are unchanged. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration) documents branch-specific suppression and default enablement for unmatched branches.

Expected automatic builds are zero for projects that read this root configuration on the initial push. The repository is linked to multiple projects and the connector does not establish every project's root or effective configuration. Therefore the total cannot be guaranteed without checking all project roots. The earlier comparable branch produced six previews. Verify each linked project's root and applicable configuration before any push. No test push or project setting change was made.

## Runtime

The production-profile iOS fingerprint is `4554768ed8197fe4ca26bbd52975a321e85a274d`, matching submitted production build 11. Android candidate fingerprint is `36985600fe4e1b5b117533e2c14a9bf73975faf3`. EAS has no finished production Android build for comparison. No native build or OTA update was initiated.

## Visual evidence

- [Office light](screenshots/after-light-390.png)
- [Office dark](screenshots/after-dark-390.png)
- [Field after switching](screenshots/after-dark-390-field.png)
- [Small screen with enlarged text](screenshots/after-dark-320-large.png)
- [Before](screenshots/before-light-390.png)

These are local browser-adapter previews using synthetic data. Verify native safe areas, font scaling, navigation, notification recovery, keyboard behavior and completion confirmation on physical devices.
