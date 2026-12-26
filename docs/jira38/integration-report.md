# Jira #38 concurrent workstream integration

Source candidate d28bd19c79cb17d6caf3acb0769ea12c77cc6177.
Rental rule management fbf9ffc7279f3d327cfd40d37fe7cf570d2346d4.
The other branch was read with git show and remains untouched. No merge was performed.

| Area | Decision |
| --- | --- |
| Editor and delivery page | Adopt the management editor and its edit, deactivate and confirmed delete controls. |
| Save action | Retain strict blank/null and explicit-zero parsing, tenant-scoped updates and duplicate active-rule checks. Preserve zone entries absent from the submitted form. |
| Management action | Integrate tenant-scoped deactivate/delete with permission checks and explicit delete confirmation. |
| Cache | Invalidate the public promotion inventory tag and relevant paths after changes. |
| Pricing and checkout | Retain the candidate's mileage resolution, fail-closed address validation, signed pricing and duplicate-rule detection. Do not replace these with the older branch implementations. |
| Database and finance | No schema changes or changes to the permanent ledger. No production operations. |

No unresolved textual integration conflict remains. Owner review should confirm the management UI's delete capability and the intended category scope before release. Production configuration correction remains separately authorized. Jira #186 stays excluded.
