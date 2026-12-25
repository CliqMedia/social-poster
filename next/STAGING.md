# Automated development / staging

The public-app branch remains independent of the private v1 service. The
experimental staging server uses a managed OpenID Connect provider, persistent
SQLite identity and session records, encrypted workspace account stores, and
secure HTTPS cookies. It binds each provider OAuth transaction to the browser
session and workspace, and lists only the signed-in user's account metadata.
The demo composer is separate: **there is no live publishing endpoint enabled
in staging**. Provider OAuth exchanges are implemented but not validated with
live provider credentials; the automated tests use simulated providers.

## Run in a dedicated environment (Node 24)

```sh
cd next
npm ci
npm test
npm start
```

Configure the variables in a private hosting secret store. Never use the
personal Railway service, its volume or its secret for staging.

| Setting | Purpose |
|---|---|
| STAGING_MODE | true (required safety switch) |
| PUBLIC_BASE_URL | New HTTPS staging origin, with no path |
| OIDC_ISSUER | HTTPS issuer from a managed OIDC provider |
| OIDC_CLIENT_ID | OIDC web application client ID |
| OIDC_CLIENT_SECRET | OIDC confidential client secret |
| WORKSPACE_MASTER_KEY | Independent 64-character hex key, generated and stored privately |
| STAGING_DATA_DIR | Private volume directory, e.g. /data/staging |
| TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET | Optional approved sandbox app credentials |
| IG_APP_ID / IG_APP_SECRET | Optional Instagram Login app credentials |
| IG_SCOPES | Optional override set from the current approved Meta scope configuration |

Register the exact HTTPS staging origin with these paths at the appropriate
providers: /auth/callback (OIDC), /social/callback/tiktok, and
/social/callback/instagram. The app refuses to start without the core identity
configuration. The provider buttons are disabled when their app credentials
are absent.

## Automation and release control

- CI runs Node 24 staging and existing bridge tests and syntax checks on the
  development branch; no deployment or release is triggered.
- Use a separate Railway staging service and volume only once a managed identity
  tenant and the actual staging hostname are available. Staging service costs
  are not covered by the source code.
- Before public launch: publish truthful legal/policy contact information,
  add verified provider disconnect/revocation and account deletion, hardened
  edge rate limiting, review/audit logging and retention, production transactional
  account storage and independent security review. Add the live publishing flow
  and test it with authorized sandbox accounts, including account-owned status
  IDs and explicit user review of live provider privacy and interaction options.
- Apply for platform reviews with the real working app and accurate demo, not
  the simulated UI. TikTok approval is not guaranteed, even with open source.
  Platform posting limits remain applicable.

The managed identity provider and social platform accounts require owner
authorization and approved credentials. Do not paste them into chats or source.
