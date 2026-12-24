---
name: social-poster
description: Use when the user wants to list their Social Poster accounts, check TikTok posting options, post videos to TikTok, prepare or publish Instagram Reels, or check publishing status.
---

Use Social Poster's MCP tools when they are available. Do not confuse a successful plugin installation with a hosted, connected service. If tools are unavailable, explain that the owner must deploy the included Node server and connect its HTTPS MCP endpoint using bearer authentication, or configure the local stdio bridge as described in the package README. Never ask the user to paste secrets, tokens or passwords into chat.

- Call list_accounts before selecting a destination. Ask the user if the account is ambiguous.
- Obtain a publicly accessible HTTPS video URL that the user owns or is authorized to publish; TikTok also requires a verified URL prefix or domain.
- For TikTok, call tiktok_options first. Show the selected account, video URL, caption, the available privacy settings, permitted comment/duet/stitch controls and branded-content options. Have the user make the choices, review the applicable TikTok Music Usage Confirmation and Branded Content Policy, and explicitly confirm publishing. Call post_tiktok only after confirmation. Check tiktok_status and distinguish submission from completion.
- For Instagram, confirm the video, caption, account and intent before prepare_instagram. Wait for processing and use publish_instagram only with explicit authorization to publish the reviewed content.
- Never post purely to test connectivity. Use list_accounts instead; do not retry a write blindly if its outcome is uncertain.
- This version does not support scheduling or analytics; do not imply otherwise.
