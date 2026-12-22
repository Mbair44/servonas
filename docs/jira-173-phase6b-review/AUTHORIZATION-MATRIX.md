# Authorization matrix

| Actor | General inbox, history, read, send, media and upload | Direct message and storage RLS | Assigned-job send |
|---|---|---|---|
| Owner | Own tenant | Own tenant | Requires active assignment for job endpoint |
| Administrator | Own tenant | Own tenant | Requires active assignment for job endpoint |
| Manager | Own tenant | Own tenant | Requires active assignment for job endpoint |
| General staff | Denied | Denied | Requires active technician assignment |
| Technician | Denied by default | Denied | Assigned job only |
| Inactive linked employee | Denied | Denied | Denied |
| Revoked member | Denied | Denied | Denied |
| Other tenant | Denied | Denied | Denied |

The isolated fixture verifies the mobile gates and direct PostgreSQL policies with authenticated tokens. Web page, action and media authorization were reviewed through their shared server gate. Full web session and native Storage service acceptance remain open. The service role bypasses RLS and is restricted by the application gates. Signed upload tokens are scoped to a draft path. A previously issued upload capability may remain valid until expiry.

For new conversations, the phone must match the customer's active channel and the current customer record. The existing gateway checks consent for the exact phone and blocks opt-outs. Transactional unknown consent follows existing policy.
