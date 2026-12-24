# Social Poster 1.2.0 — private plugin

The original Node.js server and its six TikTok/Instagram MCP tools are included.
The private plugin contains a reusable workflow and a local stdio MCP bridge.
Uploading its ZIP does **not** host the Node process or authorize social accounts.

## 1. Host the actual server

Deploy this directory to a Node.js server (Node >=20.6) with an HTTPS domain,
durable private storage and outbound access to the platform APIs.
Run `npm install`, copy `.env.example` to `.env`, configure the values and
run `npm start`. Configure your hosting provider's HTTPS reverse proxy to
forward to the port set in PORT. GET /health returns {"status":"ok"} after setting SECRET, or {"status":"setup_required"} before configuration. In setup mode account and MCP operations are disabled.
Generate a long random SECRET, for example with `openssl rand -hex 32`.
Store it and the platform credentials in your host's secret store, never in the
plugin archive or chat. Set BASE_URL to the actual HTTPS origin (no trailing
slash), and ACCOUNTS_FILE to a private persistent file location.

The MCP endpoint is now BASE_URL/mcp (without the secret in the URL). It uses
an Authorization: Bearer SECRET header. The old secret-in-MCP-URL route is
removed intentionally. Use /connect/:platform and enter your server secret in the password form. The secret is no longer in the URL. OAuth state remains time-limited and platform-bound. The account store is encrypted using AES-256-GCM with a key derived from SECRET. Never commit or expose the store, back it up securely, and retain the original secret: rotating it requires reconnecting accounts or securely migrating the encrypted store. This is a personal, single-owner server; separate users require individual authentication.

## 2. Authorize platform accounts

- TikTok: configure an app with Login Kit and Content Posting API Direct Post.
  Register BASE_URL/callback/tiktok, enable the user.info.basic and video.publish
  scopes, and verify the domain or URL prefix hosting the videos. Production
  posting requires appropriate app approval; unapproved integrations may have
  visibility and usage restrictions.
- Instagram: configure Instagram API with Instagram Login in a Meta developer
  app. Register BASE_URL/callback/instagram and enable
  instagram_business_basic and instagram_business_content_publish. Use
  professional (Creator or Business) accounts and obtain any required access.
- Open BASE_URL/connect/tiktok or BASE_URL/connect/instagram on your device and enter your server secret in the password form. Repeat per account. Do not disclose your credentials.
- Keep platform app permissions, account eligibility, quotas and review status
  under review; provider-side behavior was not verified with live credentials.

## 3. Connect the plugin

**ChatGPT web:** The private account upload saves the workflow and source
package but cannot run its local stdio process on the web. Once the service is
deployed, connect the actual HTTPS URL BASE_URL/mcp via the host's supported
remote MCP connection flow with bearer API-key authentication, or update
the plugin's mcp.json to use a verified streamable-http endpoint and portable
API-key auth metadata. Do not put the key in the manifest.
A real endpoint has not been supplied, so the archive does not pretend to
have an active remote connection.

**Local MCP client:** The portable mcp.json starts the included dependency-free
Node stdio bridge. Node must be on PATH. Set SOCIAL_POSTER_MCP_URL and
SOCIAL_POSTER_MCP_TOKEN in the host's environment, or create the private
configuration file ~/.config/social-poster/connection.json containing the
keys "url" and "token" with your actual endpoint and secret. Restrict the
file's permissions to the owner (0600). The bridge uses JSON-RPC newline
framing and forwards requests to the stateless HTTP server over HTTPS.
It accepts JSON and SSE responses. No social credentials are embedded.

## 4. Available tools

- list_accounts: list connected accounts.
- tiktok_options: retrieve live privacy and interaction options.
- post_tiktok: initiate an approved TikTok video post with explicit settings.
- tiktok_status: check the processing status.
- prepare_instagram: create an unpublished Reel container.
- publish_instagram: after processing, publish a Reel with explicit confirmation.

The input is a publicly reachable video URL, not an uploaded file. The
package does not add analytics, timed scheduling or a video hosting service.
Never use a publish tool as a connection test. Check list_accounts instead.

## Changes from original

Portable manifest and MCP configuration, plugin workflow, stdio bridge,
bearer-authenticated MCP route, OAuth state expiration and platform binding,
health endpoint, configurable token store location and explicit Reel
publication confirmation. Encrypted account storage, secret-free URLs, and locked setup mode are added. Existing plaintext account stores require secure backup and reconnection before upgrade. Original posting APIs and account refresh logic are retained. Live platform integration still needs validation.

## Licence

MIT. See LICENSE. Never publish credentials or account records.
