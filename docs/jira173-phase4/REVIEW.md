# Jira #173 Phase 4B review

The browser screenshots use the actual dashboard components with a browser adapter and synthetic fixtures. They are local visual previews. Native simulator and physical-device acceptance remain outstanding. The clock preview supplies synthetic values to the shared clock panel and readout. Authoritative punch actions run only in the mobile app.

- [Owner light](screenshots/owner-light.png) · [Owner dark](screenshots/owner-dark.png) · [Owner empty](screenshots/owner-empty.png)
- [Technician light](screenshots/technician-light.png) · [Technician dark](screenshots/technician-dark.png) · [No assignments](screenshots/technician-empty.png)
- [Customization light](screenshots/customization-light.png) · [Customization dark](screenshots/customization-dark.png) · [Offline](screenshots/customization-offline.png) · [Conflict](screenshots/customization-conflict.png)
- [Clocked out](screenshots/technician-clocked-out.png) · [On break](screenshots/technician-break.png)

Run `node docs/jira173-phase4/render.mjs` with Chrome and workspace dependencies installed to regenerate the screenshots.

The application uses the existing job details and timekeeping actions. The new read-only dashboard booking and operation context endpoints and schedule filters require a coordinated server release before a future OTA can use them. See [Phase 4B implementation](../jira173-phase4b/IMPLEMENTATION.md) for the proposed persistence migration and financial data scope.

Physical review should cover both themes, all editor actions and restart persistence, switching users and workspaces, a real technician account, each shift state, delivery and pickup assignments, and permission-denied and offline states. Confirm job actions still use the guarded details screen. Jira #80, #92 and #93 remain independently tracked. Jira #3 is excluded.
