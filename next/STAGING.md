# Automated development / staging

The public-app branch remains independent of the private v1 service. The
experimental staging server uses a managed OpenID Connect provider, persistent
SQLite identity and session records, encrypted workspace account stores, and
secure HTTPS cookies. It binds each provider OAuth transaction to the browser
session and workspace, and lists only the signed-in user's account metadata.
The live composer and workspace-scoped publication ledger now support draft review, TikTok submission/status, Instagram container preparation/status/explicit publication, and duplicate submission protection. Publishing is **disabled by default**. Provider calls are implemented but not validated with live credentials; automated tests use simulated providers. The standalone preview remains a separate demonstration.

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
| APPROVED_MEDIA_PREFIXES | Comma-separated verified HTTPS prefixes for test media |
| AUTHORIZED_SANDBOX_PUBLISHING | Leave unset until provider test authorization and consent are confirmed |

Register the exact HTTPS staging origin with these paths at the appropriate
providers: /auth/callback (OIDC), /social/callback/tiktok, and
/social/callback/instagram. The app refuses to start without the core identity
configuration. The provider buttons are disabled when their app credentials
are absent.

## Automation and release control

- CI runs Node 24 staging and existing bridge tests and syntax checks on the
  development branch; no deployment or release is triggered.
- Use a separate Railway staging service rooted at next/ and a separate volume only once a managed identity tenant and the actual staging hostname are available. A standalone configuration file is provided for this staging service. Staging service costs
  are not covered by the source code.
- Before public launch: publish truthful legal/policy contact information,
  add verified provider disconnect/revocation and account deletion, hardened
  edge rate limiting, review/audit logging and retention, production transactional
  account storage and independent security review. Test the implemented publishing flow with authorized sandbox accounts, including account-owned status IDs and explicit user review of live provider privacy and interaction options. Add the required production consent-screen details, media-duration verification, reliable reconciliation after unknown outcomes, and platform-specific content restrictions before an audit.
- Apply for platform reviews with the real working app and accurate demo, not
  the simulated UI. TikTok approval is not guaranteed, even with open source.
  Platform posting limits remain applicable.

The managed identity provider and social platform accounts require owner
authorization and approved credentials. Do not paste them into chats or source.
