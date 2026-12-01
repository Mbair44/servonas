# EAS Update releases

The `fingerprint` runtime policy prevents an update built against a different
native project fingerprint from being delivered to an installed binary. A native
configuration or native dependency change still requires a new binary.

`preview` is intentionally separate from `production`. TestFlight builds use
the `testflight` profile, which inherits the `preview` channel and EAS
environment, so beta users cannot receive production-channel updates.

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
