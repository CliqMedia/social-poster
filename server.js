import express from "express";
import fs from "node:fs";
import crypto from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const env = process.env;
const configured = typeof env.SECRET === "string" && env.SECRET.length >= 32;
const IG = "https://graph.instagram.com";
const TT = "https://open.tiktokapis.com/v2";
const redirect = (p) => `${env.BASE_URL}/callback/${p}`;

// ---- account store (one entry per signed-in account) ----
const FILE = env.ACCOUNTS_FILE || "accounts.json";
const key = configured ? crypto.scryptSync(env.SECRET, "social-poster-token-store-v1", 32) : null;
function loadAccounts() {
  if (!configured || !fs.existsSync(FILE)) return {};
  const record = JSON.parse(fs.readFileSync(FILE, "utf8"));
  if (record.version !== 1 || !record.iv || !record.tag || !record.data)
    throw new Error("Legacy or invalid token store. Back it up securely and reconnect accounts.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(record.iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(record.data, "base64")), decipher.final()]).toString("utf8"));
}
const accounts = loadAccounts();
function save() {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(accounts), "utf8"), cipher.final()]);
  const record = { version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
  const temp = FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
  fs.renameSync(temp, FILE);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  const err = data.error;
  if (!res.ok || (err && err.code !== "ok")) throw new Error("Platform API request failed (HTTP " + res.status + "). Check app permissions, account status and platform limits.");
  return data;
}
const form = (body) => ({ method: "POST", body: new URLSearchParams(body) });
const ttPost = (token, path, body = {}) => api(TT + path, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
  body: JSON.stringify(body),
});
const ttToken = (extra) => api(`${TT}/oauth/token/`, form({
  client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, ...extra,
}));

async function account(id, platform) {
  const a = accounts[id];
  if (!a || a.platform !== platform) throw new Error(`No ${platform} account "${id}". Run list_accounts.`);
  if (platform === "tiktok" && Date.now() > a.expires - 60_000) {
    const t = await ttToken({ grant_type: "refresh_token", refresh_token: a.refresh });
    Object.assign(a, { token: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000 });
    save();
  }
  // Instagram tokens last 60 days; renew in the last 10
  if (platform === "instagram" && Date.now() > a.expires - 10 * 86_400_000) {
    const t = await api(`${IG}/refresh_access_token?grant_type=ig_refresh_token&access_token=${a.token}`);
    Object.assign(a, { token: t.access_token, expires: Date.now() + t.expires_in * 1000 });
    save();
  }
  return a;
}

// ---- sign-in pages ----
const app = express();
app.disable("x-powered-by");
app.use(express.json({limit:"128kb"}));
app.use(express.urlencoded({extended:false,limit:"4kb"}));
app.use((_req,res,next) => {
  res.set("Cache-Control","no-store");
  res.set("Referrer-Policy","no-referrer");
  res.set("X-Content-Type-Options","nosniff");
  next();
});
const states = new Map();
const secretMatches = (value) => {
  if (!configured) return false;
  const expected = Buffer.from(env.SECRET);
  const actual = Buffer.from(typeof value === "string" ? value : "");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};

app.get("/connect/:platform", (req,res) => {
  const platform = req.params.platform;
  if (!configured || !["tiktok","instagram"].includes(platform)) return res.sendStatus(404);
  res.set("Content-Security-Policy","default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.type("html").send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Social Poster</title><main><h1>Connect '+platform+'</h1><p>Enter the private server secret to continue to the social platform. Do not share it.</p><form method="post"><label>Server secret <input type="password" name="secret" required autocomplete="off"></label><button type="submit">Continue</button></form></main></html>');
});
app.post("/connect/:platform", (req, res) => {
  const { platform } = req.params;
  const secret = req.body?.secret;
  if (!secretMatches(secret) || !["tiktok", "instagram"].includes(platform)) return res.sendStatus(404);
  if (platform === "tiktok" && (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET)
      || platform === "instagram" && (!env.IG_APP_ID || !env.IG_APP_SECRET)) return res.status(503).send("This social platform has not been configured.");
  const state = crypto.randomBytes(16).toString("hex");
  for (const [key, value] of states) if (value.expires < Date.now()) states.delete(key);
  states.set(state, { platform, expires: Date.now() + 10 * 60_000 });
  const q = (o) => new URLSearchParams({ response_type: "code", redirect_uri: redirect(platform), state, ...o });
  if (platform === "tiktok") return res.redirect("https://www.tiktok.com/v2/auth/authorize/?" + q({
    client_key: env.TIKTOK_CLIENT_KEY, scope: "user.info.basic,video.publish", disable_auto_auth: "1" }));
  if (platform === "instagram") return res.redirect("https://www.instagram.com/oauth/authorize?" + q({
    client_id: env.IG_APP_ID, scope: "instagram_business_basic,instagram_business_content_publish", force_reauth: "true" }));
  res.sendStatus(404);
});

app.get("/callback/:platform", async (req, res) => {
  const { platform } = req.params;
  const { code, state } = req.query;
  const pending = states.get(state);
  states.delete(state);
  if (!pending || pending.platform !== platform || pending.expires < Date.now() || typeof code !== "string") return res.status(400).send("Sign-in failed. Start again.");
  try {
    let name;
    if (platform === "tiktok") {
      const t = await ttToken({ grant_type: "authorization_code", code, redirect_uri: redirect(platform) });
      const info = await ttPost(t.access_token, "/post/publish/creator_info/query/");
      name = info.data.creator_username;
      accounts[`tt:${name}`] = { platform, token: t.access_token, refresh: t.refresh_token,
        expires: Date.now() + t.expires_in * 1000 };
    } else if (platform === "instagram") {
      const s = await api("https://api.instagram.com/oauth/access_token", form({
        client_id: env.IG_APP_ID, client_secret: env.IG_APP_SECRET,
        grant_type: "authorization_code", redirect_uri: redirect(platform), code }));
      const short = s.data?.[0] ?? s;
      const long = await api(`${IG}/access_token?grant_type=ig_exchange_token&client_secret=${env.IG_APP_SECRET}&access_token=${short.access_token}`);
      const me = await api(`${IG}/me?fields=user_id,username&access_token=${long.access_token}`);
      name = me.username;
      accounts[`ig:${name}`] = { platform, userId: me.user_id, token: long.access_token,
        expires: Date.now() + long.expires_in * 1000 };
    } else return res.sendStatus(404);
    save();
    res.type("text").send(`Connected ${name}. You can close this tab.`);
  } catch (e) {
    console.error("OAuth callback failed for", platform);
    res.status(500).send("Sign-in failed. Check the server log.");
  }
});

// ---- ChatGPT tools ----
const reply = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });

function buildServer() {
  const server = new McpServer({ name: "social-poster", version: "1.2.0" });
  const tool = (name, description, inputSchema, readOnly, fn) =>
    server.registerTool(name, { description, inputSchema,
      annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: true } },
      async (args) => reply(await fn(args)));

  tool("list_accounts", "List connected TikTok and Instagram accounts.", {}, true,
    () => Object.keys(accounts));

  tool("tiktok_options", "Get the privacy and interaction options for a TikTok account. Call before posting and show them to the user.",
    { account: z.string() }, true,
    async (a) => (await ttPost((await account(a.account, "tiktok")).token, "/post/publish/creator_info/query/")).data);

  tool("post_tiktok",
    "Post one video to one TikTok account. First show the video link, account, caption and settings, have the user choose privacy and interactions (no defaults), and tell them: by posting they agree to TikTok's Music Usage Confirmation (plus the Branded Content Policy if branded).",
    { account: z.string(), video_url: z.string().url(), caption: z.string().max(2200),
      privacy_level: z.enum(["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"]),
      allow_comment: z.boolean(), allow_duet: z.boolean(), allow_stitch: z.boolean(),
      own_brand: z.boolean(), branded_content: z.boolean(), user_confirmed: z.literal(true) }, false,
    async (p) => {
      const { token } = await account(p.account, "tiktok");
      const r = await ttPost(token, "/post/publish/video/init/", {
        post_info: { title: p.caption, privacy_level: p.privacy_level,
          disable_comment: !p.allow_comment, disable_duet: !p.allow_duet, disable_stitch: !p.allow_stitch,
          brand_organic_toggle: p.own_brand, brand_content_toggle: p.branded_content },
        source_info: { source: "PULL_FROM_URL", video_url: p.video_url } });
      return { publish_id: r.data.publish_id, next: "Check with tiktok_status." };
    });

  tool("tiktok_status", "Check whether a TikTok post finished.",
    { account: z.string(), publish_id: z.string() }, true,
    async (p) => (await ttPost((await account(p.account, "tiktok")).token,
      "/post/publish/status/fetch/", { publish_id: p.publish_id })).data);

  tool("prepare_instagram", "Upload a video to Instagram as an unpublished Reel. Confirm account, video and caption with the user first.",
    { account: z.string(), video_url: z.string().url(), caption: z.string().max(2200) }, false,
    async (p) => {
      const a = await account(p.account, "instagram");
      const r = await api(`${IG}/${a.userId}/media`, form({
        media_type: "REELS", video_url: p.video_url, caption: p.caption, access_token: a.token }));
      return { container_id: r.id, next: "Wait about a minute, then publish_instagram." };
    });

  tool("publish_instagram", "Publish a prepared Reel once it has finished processing and the user explicitly confirms publication.",
    { account: z.string(), container_id: z.string(), user_confirmed: z.literal(true) }, false,
    async (p) => {
      const a = await account(p.account, "instagram");
      const s = await api(`${IG}/${p.container_id}?fields=status_code&access_token=${a.token}`);
      if (s.status_code !== "FINISHED") return { status: s.status_code };
      return api(`${IG}/${a.userId}/media_publish`, form({ creation_id: p.container_id, access_token: a.token }));
    });

  return server;
}

app.post("/mcp", async (req, res) => {
  const authorization = req.get("Authorization") || "";
  if (!/^Bearer /i.test(authorization) || !secretMatches(authorization.slice(7))) {
    res.set("WWW-Authenticate", "Bearer");
    return res.sendStatus(401);
  }
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/health", (_req, res) => res.json({ status: configured ? "ok" : "setup_required" }));
app.listen(env.PORT || 3000, () => console.log("social-poster running"));
