import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import readline from "node:readline";

test("stdio forwards MCP initialize, tool discovery and read-only mock call", async () => {
  const seen = [];
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, "Bearer mock-token");
    let body = "";
    for await (const chunk of req) body += chunk;
    const m = JSON.parse(body);
    seen.push(m.method);
    if (m.method === "notifications/initialized") { res.writeHead(202).end(); return; }
    const result = m.method === "initialize" ? { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "mock", version: "1.0.0" } } :
      m.method === "tools/list" ? {tools:[{name:"list_accounts",inputSchema:{type:"object"}}]} :
      { content:[{type:"text", text:"[]"}] };
    const response = JSON.stringify({jsonrpc:"2.0",id:m.id,result});
    if (m.method === "tools/list") res.writeHead(200,{"Content-Type":"text/event-stream"}).end("event: message\ndata: "+response+"\n\n");
    else res.writeHead(200,{"Content-Type":"application/json"}).end(response);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["mcp-bridge.js"], { env: {...process.env, SOCIAL_POSTER_MCP_URL: "http://127.0.0.1:"+server.address().port+"/mcp", SOCIAL_POSTER_MCP_TOKEN:"mock-token"}, stdio:["pipe","pipe","inherit"] });
  const output = readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const send = (m) => child.stdin.write(JSON.stringify({jsonrpc:"2.0",...m})+"\n");
  try {
    send({id:1,method:"initialize",params:{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"test",version:"1"}}});
    assert.equal(JSON.parse((await output.next()).value).result.protocolVersion, "2025-03-26");
    send({method:"notifications/initialized"});
    send({id:2,method:"tools/list"});
    assert.equal(JSON.parse((await output.next()).value).result.tools[0].name,"list_accounts");
    send({id:3,method:"tools/call",params:{name:"list_accounts",arguments:{}}});
    assert.equal(JSON.parse((await output.next()).value).result.content[0].text,"[]");
    assert.deepEqual(seen,["initialize","notifications/initialized","tools/list","tools/call"]);
  } finally {child.stdin.end(); child.kill(); server.close();}
});
