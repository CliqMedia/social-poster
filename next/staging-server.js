// Staging app server only. Never run with the private server's volume or secret.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const digest=s=>createHash('sha256').update(s).digest('hex');
const cookie=(name,value,age)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const cookieValue=(req,name)=>{
 const all=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));
 return all.length===1?all[0].slice(name.length+1):'';
};
const sessionName='__Host-sp-session',loginName='__Host-sp-login';
const htmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const page=(title,body)=>'<!doctype html><html lang="en"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>'+htmlEscape(title)+' | Social Poster</title><style>body{margin:0;background:#f7f8f4;color:#14271f;font:16px system-ui}main{max-width:780px;margin:60px auto;padding:24px}h1{font-size:40px;letter-spacing:-2px}a,button{color:#fff;background:#155e49;padding:12px 16px;border:0;border-radius:9px;display:inline-block;text-decoration:none;font:inherit;cursor:pointer}section{background:#fff;padding:20px;border-radius:16px;border:1px solid #dfe5df;margin:15px 0}form{display:inline-block;margin:8px 8px 8px 0}small{color:#65756e}ul{padding-left:20px}li{margin:8px 0}button:disabled{opacity:.5;cursor:default}</style><main><h1>Social Poster</h1>'+body+'</main></html>';
export function stagingServer({identity,workspaces,oidc,social,baseUrl,previewFile,logger=()=>{}}){
 const base=new URL(baseUrl);
 if(base.protocol!=='https:'||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw new Error('HTTPS origin required');
 const rate=new Map();
 const limiter=(req,key)=>{
  // Use direct socket identity, not untrusted forwarding headers. On a reverse
  // proxy this is a global safety ceiling; add trusted edge per-IP limits.
  const now=Date.now(),id=key+':'+req.socket.remoteAddress;
  const current=rate.get(id);if(!current||current.until<=now){rate.set(id,{count:1,until:now+60000});return true}
  return ++current.count<=120;
 };
 const clean=setInterval(()=>{identity.cleanup();for(const [key,val] of rate)if(val.until<Date.now())rate.delete(key)},60000);clean.unref();
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  const send=(status,data,type='text/plain; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type});res.end(data)};
  const redirect=url=>{res.writeHead(303,{Location:url});res.end()};
  const session=cookieValue(req,sessionName);
  const workspace=identity.authenticate(session);
  const json=(status,value)=>send(status,JSON.stringify(value),'application/json; charset=utf-8');
  try{
   const u=new URL(req.url,base);if(u.origin!==base.origin)return send(400,'Invalid request');
   const route=u.pathname,method=req.method;
   if(method==='GET'&&route==='/health')return json(200,{status:'staging'});
   if(method==='GET'&&route==='/preview'){
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    return send(200,readFileSync(previewFile,'utf8'),'text/html; charset=utf-8');
   }
   if(method==='GET'&&route==='/'){
    if(!workspace)return send(200,page('Independent creator workspace','<p>Open-source social publishing for creators.</p><section><h2>Staging workspace</h2><p>Sign in to manage your own connected accounts. Publishing is not enabled in staging.</p><a href="/auth/login">Sign in or register</a> <a href="/preview">Explore demo</a></section>'),'text/html; charset=utf-8');
    const accounts=workspaces.listAccounts(workspace);
    const rows=accounts.length?'<ul>'+accounts.map(a=>'<li>'+htmlEscape(a.platform)+' · '+htmlEscape(a.username)+'</li>').join('')+'</ul>':'<p>No social accounts connected.</p>';
    return send(200,page('Workspace','<p>Your private workspace. This is an integration staging environment.</p><section><h2>Connected accounts</h2>'+rows+['tiktok','instagram'].map(p=>'<form method="post" action="/social/connect/'+p+'"><button'+(social.available(p)?'':' disabled')+'>Connect '+p+'</button></form>').join('')+'</section><section><h2>Publishing</h2><p>Live publishing is disabled until platform review and workspace security testing are completed.</p><a href="/preview">Try draft workflow</a></section><form method="post" action="/auth/logout"><button>Sign out</button></form>'),'text/html; charset=utf-8');
   }
   if(method==='GET'&&route==='/auth/login'){
    if(!limiter(req,'oidc'))return send(429,'Try later');
    const start=await oidc.start(),pending=identity.pending('oidc',start.checks);
    res.setHeader('Set-Cookie',cookie(loginName,pending,600));return redirect(start.url);
   }
   if(method==='GET'&&route==='/auth/callback'){
    const pending=identity.consume(cookieValue(req,loginName),'oidc');
    res.setHeader('Set-Cookie',cookie(loginName,'',0));
    if(!pending)return send(400,'Invalid or expired sign-in transaction');
    const principal=await oidc.finish(u.href,pending);
    const id=identity.workspace(principal.issuer,principal.subject,()=>workspaces.createWorkspace().id);
    if(workspace)identity.revoke(session);
    const next=identity.session(id);
    res.setHeader('Set-Cookie',[cookie(loginName,'',0),cookie(sessionName,next,28800)]);return redirect('/');
   }
   // All following operations require a real session. No tenant identifier from
   // query/body/header is accepted or used as authority.
   if(!workspace)return json(401,{error:'Sign in required'});
   if(method==='GET'&&route==='/api/accounts')return json(200,{accounts:workspaces.listAccounts(workspace)});
   if(method==='POST'&&req.headers.origin!==base.origin)return send(403,'Origin not allowed');
   if(method==='POST'&&route==='/auth/logout'){
    identity.revoke(session);res.setHeader('Set-Cookie',cookie(sessionName,'',0));return redirect('/');
   }
   const connect=route.match(/^\/social\/connect\/(tiktok|instagram)$/);
   if(method==='POST'&&connect){
    if(!limiter(req,'social'))return send(429,'Try later');
    const platform=connect[1];if(!social.available(platform))return send(503,'Platform not configured');
    const state=identity.pending(platform,{workspace,sessionHash:digest(session)});
    return redirect(social.authorize(platform,state));
   }
   const callback=route.match(/^\/social\/callback\/(tiktok|instagram)$/);
   if(method==='GET'&&callback){
    const platform=callback[1],pending=identity.consume(u.searchParams.get('state'),platform);
    if(!pending||pending.workspace!==workspace||pending.sessionHash!==digest(session))return send(400,'Invalid account connection transaction');
    const account=await social.exchange(platform,u.searchParams.get('code'));workspaces.saveAccount(workspace,account);return redirect('/');
   }
   return send(404,'Not found');
  }catch{logger('staging request failed');return send(500,'Request could not be completed');}
 });
 server.on('close',()=>clearInterval(clean));
 return server;
}
