# EAS Update releases

The `fingerprint` runtime policy prevents an update built against a different
native project fingerprint from being delivered to an installed binary. A native
configuration or native dependency change still requires a new binary.

`preview` is for internal testing. TestFlight builds use the `production`
profile and subscribe to the `production` channel. TestFlight is a distribution
method, not an EAS update channel.

## Prerequisite

Create EAS environments named `preview` and `production`, then set the public
mobile variables in each environment: `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_API_BASE_URL`. Do not store
service-role keys or other secrets in `EXPO_PUBLIC_*` variables. Confirm each
API base URL is the intended HTTPS origin before releasing an update.

## Updates and rollback

From `apps/mobile`, publish a preview update with:

```sh
node scripts/publish-compatible-update.mjs <preview-build-id> preview --publish --message "Describe the change"
```

Publish a production update only after validation with:

```sh
node scripts/publish-compatible-update.mjs <installed-production-build-id> production --publish --message "Describe the change"
```

To roll back, republish the last known-good Git revision to the same channel
and environment. Do not change channels to roll back; that could cross the
preview/production boundary.

```sh
git switch <known-good-commit>
node scripts/publish-compatible-update.mjs <installed-production-build-id> production --publish --message "Rollback"
```

## Future native builds

Build an internal preview binary with `eas build --profile preview`, or a
TestFlight/App Store binary with `eas build --profile production`. Build a new binary whenever the runtime
fingerprint changes; it will be compatible only with updates that have the same
fingerprint.
