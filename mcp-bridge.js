// Dependency-free stdio-to-stateless Streamable HTTP MCP bridge for local hosts.
import readline from "node:readline";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const configPath = process.env.SOCIAL_POSTER_CONFIG || join(homedir(), ".config", "social-poster", "connection.json");
let config = {};
try { config = JSON.parse(readFileSync(configPath, "utf8")); } catch (e) { if (e.code !== "ENOENT") console.error("Could not read Social Poster connection configuration"); }
const endpoint = process.env.SOCIAL_POSTER_MCP_URL || config.url;
const token = process.env.SOCIAL_POSTER_MCP_TOKEN || config.token;
const output = message => process.stdout.write(JSON.stringify(message) + "\n");
let protocolVersion;
function checkConfig() {
  if (!endpoint || !token) throw new Error("Social Poster connection not configured. See the README for hosting and authentication setup.");
  const u = new URL(endpoint);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))) throw new Error("Social Poster requires HTTPS except for local testing.");
  if (u.username || u.password || u.search || u.hash) throw new Error("Use a clean MCP URL without embedded credentials, query or fragment.");
}
async function forward(message) {
  const hasId = Object.hasOwn(message, "id");
  try {
    checkConfig();
    const headers = { "Content-Type": "application/json", "Accept": "application/json, text/event-stream", Authorization: "Bearer " + token };
    if (protocolVersion) headers["MCP-Protocol-Version"] = protocolVersion;
    const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(message), redirect: "error", signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error("Social Poster MCP HTTP " + res.status);
    if (res.status === 202 || res.status === 204) { if (hasId) throw new Error("MCP server returned no response"); return; }
    const publish = item => {
      if (message.method === "initialize" && item.result?.protocolVersion) protocolVersion = item.result.protocolVersion;
      output(item);
      return Object.hasOwn(item, "id") && item.id === message.id;
    };
    if (res.headers.get("content-type")?.includes("text/event-stream")) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let match;
          while ((match = /\r?\n\r?\n/.exec(buffer))) {
            const event = buffer.slice(0, match.index);
            buffer = buffer.slice(match.index + match[0].length);
            const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
            if (data && publish(JSON.parse(data)) && hasId) return;
          }
          if (done) break;
        }
      } finally { await reader.cancel().catch(() => {}); }
      if (hasId) throw new Error("MCP stream closed without a response");
    } else {
      publish(await res.json());
    }
  } catch (e) {
    if (hasId) output({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: e.message } });
    else console.error("Social Poster notification could not be forwarded");
  }
}
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  let message;
  try { message = JSON.parse(line); }
  catch { output({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}}); continue; }
  await forward(message);
}
