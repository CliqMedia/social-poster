// Platform adapter. Every request is made only after the caller has resolved
// the account through the authenticated workspace. No user-controlled API hosts.
const tt='https://open.tiktokapis.com/v2',ig='https://graph.instagram.com';
const privacy=new Set(['PUBLIC_TO_EVERYONE','MUTUAL_FOLLOW_FRIENDS','FOLLOWER_OF_CREATOR','SELF_ONLY']);
export function validateDraft(input,platform,allowedPrefixes){
 if(!input||typeof input.videoUrl!=='string'||typeof input.caption!=='string'||input.caption.length>2200||input.videoUrl.length>2048)throw new Error('Invalid draft fields');
 const url=new URL(input.videoUrl);
 if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new Error('HTTPS media URL required');
 // Exact origin and path-prefix boundary; disallow query-bearing configured
 // prefix and ambiguous encoded path delimiters.
 if(/%2f|%5c|%2e/i.test(url.pathname))throw new Error('Ambiguous URL path');
 if(!allowedPrefixes.some(raw=>{
  const prefix=new URL(raw);if(prefix.protocol!=='https:'||prefix.username||prefix.password||prefix.search||prefix.hash)return false;
  return url.origin===prefix.origin&&(url.pathname===prefix.pathname||url.pathname.startsWith(prefix.pathname.endsWith('/')?prefix.pathname:prefix.pathname+'/'));
 }))throw new Error('Media URL is not within an approved prefix');
 const details={videoUrl:url.href,caption:input.caption};
 if(platform==='tiktok'){
  if(!privacy.has(input.privacyLevel))throw new Error('Choose privacy');
  for(const key of ['allowComment','allowDuet','allowStitch','ownBrand','brandedContent'])if(typeof input[key]!=='boolean')throw new Error('Set all interaction and commercial-content preferences');
  Object.assign(details,{privacyLevel:input.privacyLevel,allowComment:input.allowComment,allowDuet:input.allowDuet,allowStitch:input.allowStitch,ownBrand:input.ownBrand,brandedContent:input.brandedContent});
  if(details.brandedContent&&details.privacyLevel==='SELF_ONLY')throw new Error('Branded content cannot use private visibility');
 }
 if(!['tiktok','instagram'].includes(platform))throw new Error('Unsupported platform');
 return details;
}
export function validateTikTokChoices(details,creator){
 if(!creator||!Array.isArray(creator.privacy_level_options)||!creator.privacy_level_options.includes(details.privacyLevel))throw new Error('Privacy choice no longer available');
 for(const [choice,flag] of [['allowComment','comment_disabled'],['allowDuet','duet_disabled'],['allowStitch','stitch_disabled']])if(details[choice]&&creator[flag])throw new Error('An interaction is disabled by the creator account');
}
const form=body=>({method:'POST',body:new URLSearchParams(body)});
async function api(url,opts={}){
 const res=await fetch(url,{...opts,signal:AbortSignal.timeout(20000),redirect:'error'});
 const d=await res.json().catch(()=>null);
 if(!res.ok||!d||(d.error&&d.error.code!=='ok'))throw new Error('Provider API request failed');
 return d;
}
export function publicationProvider(env,workspaces){
 const pending=new Map();
 async function account(workspace,platform,accountId){
  const existing=workspaces.getAccount(workspace,platform,accountId);
  if(!existing)throw new Error('Account no longer connected');
  if(!Number.isFinite(existing.expires))throw new Error('Account needs reconnection');
  if(existing.expires>Date.now()+(platform==='tiktok'?60000:10*86400000))return existing;
  const key=workspace+':'+platform+':'+accountId;
  if(!pending.has(key)){
   pending.set(key,(async()=>{
    let token;
    if(platform==='tiktok'){
     if(!existing.refresh)throw new Error('Reconnect account');
     token=await api(tt+'/oauth/token/',form({client_key:env.TIKTOK_CLIENT_KEY,client_secret:env.TIKTOK_CLIENT_SECRET,grant_type:'refresh_token',refresh_token:existing.refresh}));
    }else token=await api(ig+'/refresh_access_token?'+new URLSearchParams({grant_type:'ig_refresh_token',access_token:existing.token}));
    if(typeof token.access_token!=='string'||!Number.isFinite(Number(token.expires_in)))throw new Error('Invalid refresh response');
    const updated={...existing,token:token.access_token,refresh:token.refresh_token||existing.refresh,expires:Date.now()+Number(token.expires_in)*1000};
    if(!workspaces.getAccount(workspace,platform,accountId))throw new Error('Account disconnected during refresh');
    workspaces.saveAccount(workspace,updated);return updated;
   })().finally(()=>pending.delete(key)));
  }
  return pending.get(key);
 }
 const ttPost=(token,path,data)=>api(tt+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json; charset=UTF-8'},body:JSON.stringify(data)});
 return {
  async options(workspace,id){const a=await account(workspace,'tiktok',id);return (await ttPost(a.token,'/post/publish/creator_info/query/',{})).data},
  async submit(workspace,post){
   const a=await account(workspace,post.platform,post.accountId),p=post.details;
   if(post.platform==='tiktok'){
    const live=(await ttPost(a.token,'/post/publish/creator_info/query/',{})).data;validateTikTokChoices(p,live);
    const r=await ttPost(a.token,'/post/publish/video/init/',{post_info:{title:p.caption,privacy_level:p.privacyLevel,disable_comment:!p.allowComment,disable_duet:!p.allowDuet,disable_stitch:!p.allowStitch,brand_organic_toggle:p.ownBrand,brand_content_toggle:p.brandedContent},source_info:{source:'PULL_FROM_URL',video_url:p.videoUrl}});
    if(typeof r.data?.publish_id!=='string')throw new Error('Missing publish ID');
    return {status:'submitted',providerId:r.data.publish_id};
   }
   const r=await api(ig+'/'+encodeURIComponent(a.accountId)+'/media',form({media_type:'REELS',video_url:p.videoUrl,caption:p.caption,access_token:a.token}));
   if(typeof r.id!=='string')throw new Error('Missing container ID');return {status:'processing',providerId:r.id};
  },
  async status(workspace,post){
   const a=await account(workspace,post.platform,post.accountId);
   if(post.platform==='tiktok'){
    const r=await ttPost(a.token,'/post/publish/status/fetch/',{publish_id:post.providerId});
    const status=r.data?.status;return status==='PUBLISH_COMPLETE'?'published':status==='FAILED'?'failed':post.status;
   }
   const r=await api(ig+'/'+encodeURIComponent(post.providerId)+'?fields=status_code',{headers:{Authorization:'Bearer '+a.token}});
   return r.status_code==='FINISHED'?'ready':['ERROR','EXPIRED'].includes(r.status_code)?'failed':post.status;
  },
  async finish(workspace,post){
   const a=await account(workspace,'instagram',post.accountId);
   const r=await api(ig+'/'+encodeURIComponent(a.accountId)+'/media_publish',form({creation_id:post.providerId,access_token:a.token}));
   if(typeof r.id!=='string')throw new Error('Missing media ID');return r.id;
  }
 };
}
