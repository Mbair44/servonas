# EAS Update releases

The `fingerprint` runtime policy prevents an update built against a different
native project fingerprint from being delivered to an installed binary. A native
configuration or native dependency change still requires a new binary.

`preview` is intentionally separate from `production`. TestFlight builds use
the `testflight` profile, which inherits the `preview` channel and EAS
environment, so beta users cannot receive production-channel updates.

## OTA compatibility verification — #3 / #74

**Status: verified; publication is held.** The owner successfully retrieved
authenticated metadata for production Build 10:

- Build ID: `9f2206e8-9771-4521-af07-17b1c25521ce`
- Build number: `10`
- Runtime version: `09de96518368c22efcfa309426151d114c188b50`
- Native fingerprint: `09de96518368c22efcfa309426151d114c188b50`
- Channel: `production`
- Build baseline: `40f90478ef4c99841931c8b73aef4c3cdb8ff6f`

The runtime version and native fingerprint exactly match the combined OTA
candidate `b7c2063abb822c69aab6306539cbc7f5a1795329`. The scoped changes are
therefore OTA-compatible and do not require a new native build.

The release mapping and sequence are fixed as follows:

1. The EAS `production` channel maps to the production release branch and
   production environment; preview and TestFlight remain isolated on
   `preview`.
2. The known-good rollback target is the existing production update group;
   rollback must republish that group’s Git revision to the `production`
   channel, without switching channels.
3. Backend PR #1034 at commit `c40364db` must release first, followed by the
   required CI validation and explicit owner approval.
4. Only after those gates pass may the combined OTA candidate be published.

No publication or deployment has been performed. Do not publish or deploy
until backend release, CI validation, and owner approval are complete.

## Prerequisite

Create EAS environments named `preview` and `production`, then set the public
mobile variables in each environment: `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_API_BASE_URL`. Do not store
service-role keys or other secrets in `EXPO_PUBLIC_*` variables. Confirm each
API base URL is the intended HTTPS origin before releasing an update.

## Updates and rollback

From `apps/mobile`, publish a preview update with:

```sh
eas update --channel preview --environment preview --message "Describe the change"
```

Publish a production update only after validation with:

```sh
eas update --channel production --environment production --message "Describe the change"
```

To roll back, republish the last known-good Git revision to the same channel
and environment. Do not change channels to roll back; that could cross the
preview/production boundary.

```sh
git switch <known-good-commit>
eas update --channel production --environment production --message "Rollback"
```

## Future native builds

Build an internal preview binary with `eas build --profile preview`, a
TestFlight binary with `eas build --profile testflight`, or an App Store binary
with `eas build --profile production`. Build a new binary whenever the runtime
fingerprint changes; it will be compatible only with updates that have the same
fingerprint.
