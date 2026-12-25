// Staging app server only. Never run with the private server's volume or secret.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { validateDraft, validateTikTokChoices } from './publishing.js';
const digest=s=>createHash('sha256').update(s).digest('hex');
const cookie=(name,value,age)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const cookieValue=(req,name)=>{
 const all=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));
 return all.length===1?all[0].slice(name.length+1):'';
};
const sessionName='__Host-sp-session',loginName='__Host-sp-login';
const htmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const page=(title,body)=>'<!doctype html><html lang="en"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>'+htmlEscape(title)+' | Social Poster</title><style>body{margin:0;background:#f7f8f4;color:#14271f;font:16px system-ui}main{max-width:780px;margin:60px auto;padding:24px}h1{font-size:40px;letter-spacing:-2px}a,button{color:#fff;background:#155e49;padding:12px 16px;border:0;border-radius:9px;display:inline-block;text-decoration:none;font:inherit;cursor:pointer}section{background:#fff;padding:20px;border-radius:16px;border:1px solid #dfe5df;margin:15px 0}form{display:inline-block;margin:8px 8px 8px 0}small{color:#65756e}ul{padding-left:20px}li{margin:8px 0}button:disabled{opacity:.5;cursor:default}</style><main><h1>Social Poster</h1>'+body+'</main></html>';
export function stagingServer({identity,workspaces,oidc,social,baseUrl,previewFile,posts,publisher,allowedMediaPrefixes=[],enablePublishing=false,logger=()=>{}}){
 const base=new URL(baseUrl);
 if(base.protocol!=='https:'||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw new Error('HTTPS origin required');
 const rate=new Map();
 const body=async req=>{
  if(!String(req.headers['content-type']||'').startsWith('application/x-www-form-urlencoded'))throw new Error('Unsupported request');
  let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>16000)throw new Error('Request too large');chunks.push(c)}
  const parsed=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));for(const key of parsed.keys())if(parsed.getAll(key).length!==1)throw new Error('Duplicate field');return parsed;
 };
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
    return send(200,page('Workspace','<p>Your private workspace. This is an integration staging environment.</p><section><h2>Connected accounts</h2>'+rows+['tiktok','instagram'].map(p=>'<form method="post" action="/social/connect/'+p+'"><button'+(social.available(p)?'':' disabled')+'>Connect '+p+'</button></form>').join('')+'</section><section><h2>Publishing</h2><p>'+ (enablePublishing?'Publishing is enabled for authorised testing.':'Live publishing is disabled until review and security testing are completed.') +'</p>'+ (posts?'<a href="/compose">Create draft</a> <a href="/posts">Post activity</a> ':'') +'<a href="/preview">Try demo</a></section><form method="post" action="/auth/logout"><button>Sign out</button></form>'),'text/html; charset=utf-8');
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
   if(posts&&publisher&&method==='GET'&&route==='/posts'){
    const rows=posts.list(workspace).map(p=>'<li><a href="/posts/'+p.id+'">'+htmlEscape(p.platform)+' · '+htmlEscape(p.status)+'</a></li>').join('');
    return send(200,page('Post activity','<h2>Post activity</h2><ul>'+rows+'</ul><a href="/compose">Create draft</a> <a href="/">Workspace</a>'),'text/html; charset=utf-8');
   }
   if(posts&&publisher&&method==='GET'&&route==='/compose'){
    const list=workspaces.listAccounts(workspace);
    const platform=u.searchParams.get('platform'),accountId=u.searchParams.get('account');
    const account=list.find(a=>a.platform===platform&&a.accountId===accountId);
    const links=list.map(a=>'<li><a href="/compose?'+htmlEscape(new URLSearchParams({platform:a.platform,account:a.accountId}).toString())+'">'+htmlEscape(a.platform+' · '+a.username)+'</a></li>').join('');
    if(!account)return send(200,page('Create draft','<h2>Choose an account</h2><ul>'+links+'</ul><a href="/">Workspace</a>'),'text/html; charset=utf-8');
    let options='';
    if(platform==='tiktok'){
     const creator=await publisher.options(workspace,accountId);
     const values=Array.isArray(creator?.privacy_level_options)?creator.privacy_level_options:[];
     options='<p>Creator: '+htmlEscape(creator?.creator_username||account.username)+'</p><label>Privacy <select name="privacyLevel" required><option value="">Choose</option>'+values.map(v=>'<option value="'+htmlEscape(v)+'">'+htmlEscape(v)+'</option>').join('')+'</select></label>';
     for(const [key,label,disabled] of [['allowComment','Comments',creator?.comment_disabled],['allowDuet','Duet',creator?.duet_disabled],['allowStitch','Stitch',creator?.stitch_disabled]])options+='<label><input type="checkbox" name="'+key+'" value="true" '+(disabled?'disabled':'')+'> Allow '+label+'</label><br>';
     options+='<label><input type="checkbox" name="ownBrand" value="true"> Promote own brand</label><br><label><input type="checkbox" name="brandedContent" value="true"> Branded content / paid partnership</label>';
    }
    const content='<h2>Create draft</h2><p>Account: '+htmlEscape(account.username)+'</p><form method="post" action="/compose"><input type="hidden" name="platform" value="'+htmlEscape(platform)+'"><input type="hidden" name="account" value="'+htmlEscape(accountId)+'"><label>Verified HTTPS video URL <input type="url" required maxlength="2048" name="videoUrl"></label><br><label>Caption <textarea name="caption" maxlength="2200"></textarea></label><br>'+options+'<br><button>Review draft</button></form>';
    return send(200,page('Create draft',content),'text/html; charset=utf-8');
   }
   if(posts&&publisher&&method==='POST'&&route==='/compose'){
    const data=await body(req),platform=data.get('platform'),accountId=data.get('account');
    if(!workspaces.getAccount(workspace,platform,accountId))return send(404,'Account not connected');
    const input={videoUrl:data.get('videoUrl'),caption:data.get('caption')||'',privacyLevel:data.get('privacyLevel')};
    for(const key of ['allowComment','allowDuet','allowStitch','ownBrand','brandedContent'])input[key]=data.get(key)==='true';
    let details;
    try{details=validateDraft(input,platform,allowedMediaPrefixes);if(platform==='tiktok')validateTikTokChoices(details,await publisher.options(workspace,accountId))}catch{return send(400,'Draft does not meet the media or account requirements. Return to composer.')}
    const post=posts.create(workspace,platform,accountId,details);return redirect('/posts/'+post.id);
   }
   const postRoute=route.match(/^\/posts\/([a-f0-9]{32})(?:\/(submit|status|publish))?$/);
   if(posts&&publisher&&postRoute){
    const post=posts.get(workspace,postRoute[1]),action=postRoute[2];
    if(!post)return send(404,'Post not found');
    if(method==='GET'&&!action){
     const account=workspaces.getAccount(workspace,post.platform,post.accountId);
     const p=post.details,view='<h2>Review post</h2><p>Account: '+htmlEscape(account?.username||'Disconnected')+' · '+htmlEscape(post.platform)+'</p><p>Status: '+htmlEscape(post.status)+'</p><video controls preload="none" width="240" src="'+htmlEscape(p.videoUrl)+'"></video><p>'+htmlEscape(p.caption)+'</p><p>'+htmlEscape(p.privacyLevel||'Instagram Reel')+'</p>'+(post.platform==='tiktok'?'<p>Comments: '+(p.allowComment?'on':'off')+' · Duet: '+(p.allowDuet?'on':'off')+' · Stitch: '+(p.allowStitch?'on':'off')+' · Own brand: '+(p.ownBrand?'yes':'no')+' · Branded content: '+(p.brandedContent?'yes':'no')+'</p>':'');
     const controls=enablePublishing&&account?(post.status==='draft'?'<form method="post" action="/posts/'+post.id+'/submit"><label><input type="checkbox" name="confirm" value="yes" required> I own or have permission to use this content and approve this submission.'+(post.platform==='tiktok'?' I agree to TikTok’s Music Usage Confirmation and, when applicable, its Branded Content Policy.':'')+'</label><br><button>'+ (post.platform==='tiktok'?'Submit to TikTok':'Prepare Instagram Reel')+'</button></form>':['processing','submitted'].includes(post.status)?'<form method="post" action="/posts/'+post.id+'/status"><button>Check processing status</button></form>':post.status==='ready'?'<form method="post" action="/posts/'+post.id+'/publish"><label><input type="checkbox" name="confirm" value="yes" required> I approve publishing this Reel.</label><br><button>Publish Reel</button></form>':''):'<p>Live publishing is disabled.</p>';
     res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; media-src https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
     return send(200,page('Review post',view+controls+'<p><a href="/posts">Post activity</a></p>'),'text/html; charset=utf-8');
    }
    if(method==='POST'&&action){
     if(!enablePublishing)return send(403,'Publishing disabled in staging');
     if(!workspaces.getAccount(workspace,post.platform,post.accountId))return send(404,'Account disconnected');
     const data=await body(req);
     if(action==='submit'&&post.status==='draft'&&data.get('confirm')==='yes'){
      if(post.platform==='tiktok')try{validateTikTokChoices(post.details,await publisher.options(workspace,post.accountId))}catch{return send(400,'Creator settings changed; create a new draft')}
      posts.transition(workspace,post.id,'draft','submitting');
      try{const result=await publisher.submit(workspace,post);posts.transition(workspace,post.id,'submitting',result.status,result.providerId)}catch{posts.transition(workspace,post.id,'submitting','uncertain')}
      return redirect('/posts/'+post.id);
     }
     if(action==='status'&&['processing','submitted'].includes(post.status)){
      const status=await publisher.status(workspace,post);if(status!==post.status)posts.transition(workspace,post.id,post.status,status);return redirect('/posts/'+post.id);
     }
     if(action==='publish'&&post.platform==='instagram'&&post.status==='ready'&&data.get('confirm')==='yes'){
      posts.transition(workspace,post.id,'ready','publishing');
      try{await publisher.finish(workspace,post);posts.transition(workspace,post.id,'publishing','published')}catch{posts.transition(workspace,post.id,'publishing','uncertain')}
      return redirect('/posts/'+post.id);
     }
     return send(409,'Post not ready or explicit confirmation missing');
    }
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
