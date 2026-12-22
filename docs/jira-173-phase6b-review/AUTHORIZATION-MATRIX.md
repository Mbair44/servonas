# Authorization matrix

| Actor | General conversations and media | Direct table writes | Assigned-job send |
|---|---|---|---|
| Owner, administrator, manager | Own tenant, active membership or canonical ownership | Denied | Active technician assignment required |
| General staff | Denied | Denied | Active technician assignment required |
| Technician | Denied | Denied | Assigned job customer only |
| Inactive employee or revoked member | Denied | Denied | Denied |
| Other tenant | Denied | Denied | Denied |
| Anonymous | Denied | Denied | Denied |

The existing messaging policy uses current business membership roles. The role helper has no granular messaging permission to apply. Canonical business ownership also authorizes the owner when a membership row is missing, matching the existing workspace model. Linked inactive employees are denied, and tenant identity is checked at each entry point. Financial authorization remains separate under #127. Direct Storage writes to this bucket are denied; authenticated reads require a matching ready attachment. Signed uploads are issued only after server authorization.

New conversations require an active phone association and a matching current customer record. This is not independent verification of phone ownership. Manual customer replies require explicit consent on the exact phone channel. Unknown, missing, mixed and opted-out consent fail closed.
