# Social Poster — public application development track

This folder is a **development prototype**, not a public production service.
The existing single-owner server, existing ChatGPT plugin and its hosting stay
unchanged. Individual users of the future application must never receive the
personal server secret, existing account store, or app-level credentials.

## Product

Social Poster is intended to help independent creators, small businesses and
social media teams publish their own authorised videos to their own connected
TikTok and Instagram accounts. Source remains MIT-licensed. The public service
must be genuinely available to independent users; open source alone is not
evidence that a private application meets TikTok's intended-use rules.

## Implemented foundation

- Independent random workspace identifiers and random, revocable API keys.
- Only a hash of each user key is stored, inside authenticated encryption.
- Per-workspace AES-256-GCM encryption with keys derived from a separate master
  key. Authentication rejects a swapped workspace record.
- Social account records keyed within the workspace, not globally by username.
- Account listings exclude access and refresh tokens; account removal preserves
  other workspaces.
- Automated tests for cross-workspace separation, credential rotation/revocation,
  encryption integrity, persistence and malformed inputs.

The store is a single-process local prototype for development only. It is not
yet wired to HTTP routes or authentication/authorisation middleware; callers
must only use a workspace ID obtained from a validated principal. For production,
replace the local store with transactionally isolated database persistence,
concurrency controls and protected key management. No signup, recovery, billing,
public website, OAuth, account sync, or public deployment is included here.
Use only disposable local data when experimenting.

## Release gates

1. **Identity:** select mature managed OIDC authentication with verified sign-in,
   recovery, MFA and session management. Map the issuer and subject to a private
   workspace ID; provision each workspace server-side. Make account deletion and
   disconnection available. Apply per-user and per-IP rate limits, CSRF protection,
   secure cookies, audit logs with redaction and operational monitoring.
2. **Social OAuth:** bind provider OAuth state to the authenticated workspace and
   session; use expiry, one-time consumption, and server-side redirect validation.
   Store encrypted account tokens and refresh atomically. Validate account IDs
   against the authenticated workspace for every tool and every publish/status
   operation; bind publish/container IDs to that workspace and account.
3. **User experience:** build account onboarding and a genuine user-facing
   dashboard with upload or approved media URL, thumbnail/preview, caption,
   creator identity, live provider options, explicit confirmation, status and
   disconnect. Do not use automated publishing to bypass provider limits.
   Verify media ownership and supported formats. Retain existing six MCP tools,
   using workspace-bound credentials for every call.
4. **Hosting:** separate staging and public environments from the private
   deployment, with a distinct database, master key, client credentials and
   hostname. Keep existing personal data off staging and production public
   instances. Add backups, retention, health checks and restore drills.
5. **TikTok approval:** independently register the genuine public product,
   configure Login Kit and Content Posting API Direct Post, submit scopes,
   verify website/terms/privacy and media URLs as required, record an end-to-end
   demo of the actual consent flow, and complete review and audit. Do not claim
   approval or unlimited posting. Testing and public direct posting remain subject
   to TikTok's user eligibility, privacy, and daily caps. Review:
   https://developers.tiktok.com/docs/en/content-sharing-guidelines
   https://developers.tiktok.com/docs/en/content-posting-api-get-started
   https://developers.tiktok.com/docs/en/getting-started-create-an-app
6. **Instagram approval:** use Instagram API with Instagram Login, configure the
   current official permissions and callback, confirm professional account
   eligibility, and complete any Meta app review required for external users.
   No app tokens are committed.
7. **Privacy and security review:** confirm the legal operator and contact,
   actual collected data, retention, processors, deletion, incident response,
   terms and privacy policy before publication. Test tenant isolation and OAuth
   end-to-end with disposable accounts, no posts without explicit approval.
   Independently review the auth and publishing boundary before accepting real
   external users.

## Local tests

From the repository root run:

```sh
node --test next/workspace-store.test.js tests/bridge.test.js
```

This prototype does not remove any platform's posting caps.
