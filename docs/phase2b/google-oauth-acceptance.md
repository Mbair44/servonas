# Google OAuth acceptance

## Configuration review

The owner reports the dedicated Servonas Customer Authentication Google client
is in production with verified branding and the Supabase callback registered.
Live settings have not been independently inspected or changed.

* Google Cloud's authorized redirect URI is the project's
  `https://<project-ref>.supabase.co/auth/v1/callback`. Use the exact callback
  shown by the Supabase Google provider page.
* Set the application's `NEXT_PUBLIC_SITE_URL` to its canonical HTTPS origin.
  The OAuth start route rejects a different origin in production.
* In Supabase Auth URL configuration, set the canonical Site URL and allow
  `https://<canonical-host>/auth/callback` with the query variants generated
  by the application. Signup and login include `next` and `oauth=google`;
  explicit linking uses `next=/setup/account`. Confirm the actual encoded
  URLs match the allowlist. Avoid broad host wildcards.
* Enable manual identity linking only with owner approval if it is not
  already enabled. Supabase handles verified-email automatic linking.
  The application requires a recent sign-in for explicit linking and checks
  the resulting user ID. Profile metadata is for display, never authorization.
* Keep PKCE verifier cookies, HTTPS and secure cookie settings intact. Use the
  dedicated authentication client. Leave Google Ads and other Google
  credentials unchanged. Never include secrets or tokens in evidence.

## Real-provider acceptance

Use an owner-approved test environment with a separately authorized Google
client and disposable tenant accounts. Do not create production businesses or
modify live settings for this test.

1. Sign up with a new Google identity. Verify callback, session, trusted
   display name and email, and continuation to business setup.
2. Sign in again with the same identity. Verify the same user, workspace,
   membership and entitlement are retained.
3. Sign in with an existing verified email/password account and use Sign-in
   methods to connect Google after recent authentication. Verify the same
   user ID and memberships; exercise mismatched account and cancellation.
4. Start with an anonymous website draft, authenticate, and verify only the
   verified owner can claim it. Check expired and replayed draft rejection.
5. Cancel consent and retry after an expired session. Confirm recovery to
   login or account settings without creating duplicate workspaces.

Record only pass/fail, sanitized paths and status codes. Provider consent,
identity linking and external callbacks remain blocked until a real-provider
test is authorized and completed.

References: [Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google),
[redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls),
[identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking).
