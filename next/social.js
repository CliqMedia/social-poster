// Official provider OAuth endpoints. No live API calls in the test suite.
// Provider application access, approved scopes and test users are required.
const tt='https://open.tiktokapis.com/v2',ig='https://graph.instagram.com';
async function api(url,options={}){
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(15000),redirect:'error'});
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data||(data.error&&data.error.code!=='ok'))throw new Error('Provider request failed');
 return data;
}
const form=(body)=>({method:'POST',body:new URLSearchParams(body)});
export function socialProviders(env,baseUrl){
 const callback=platform=>new URL('/social/callback/'+platform,baseUrl).href;
 const available=platform=>platform==='tiktok'?Boolean(env.TIKTOK_CLIENT_KEY&&env.TIKTOK_CLIENT_SECRET):platform==='instagram'?Boolean(env.IG_APP_ID&&env.IG_APP_SECRET):false;
 return {
  available,
  authorize(platform,state){
   if(!available(platform))throw new Error('Provider not configured');
   const common={response_type:'code',redirect_uri:callback(platform),state};
   const url=platform==='tiktok'?new URL('https://www.tiktok.com/v2/auth/authorize/'):new URL('https://www.instagram.com/oauth/authorize');
   url.search=new URLSearchParams(platform==='tiktok'?{...common,client_key:env.TIKTOK_CLIENT_KEY,scope:'user.info.basic,video.publish',disable_auto_auth:'1'}:{...common,client_id:env.IG_APP_ID,scope:env.IG_SCOPES||'instagram_business_basic,instagram_business_content_publish',force_reauth:'true'}).toString();
   return url.href;
  },
  async exchange(platform,code){
   if(!available(platform)||typeof code!=='string'||!code)throw new Error('Invalid provider callback');
   if(platform==='tiktok'){
    const t=await api(tt+'/oauth/token/',form({client_key:env.TIKTOK_CLIENT_KEY,client_secret:env.TIKTOK_CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:callback(platform)}));
    const u=await api(tt+'/user/info/?fields=open_id,display_name',{headers:{Authorization:'Bearer '+t.access_token}});
    const user=u.data?.user;
    if(!user?.open_id||typeof t.access_token!=='string'||!Number.isFinite(Number(t.expires_in)))throw new Error('Invalid TikTok response');
    return {platform,accountId:user.open_id,username:user.display_name||'TikTok account',token:t.access_token,refresh:t.refresh_token,expires:Date.now()+Number(t.expires_in)*1000};
   }
   const s=await api('https://api.instagram.com/oauth/access_token',form({client_id:env.IG_APP_ID,client_secret:env.IG_APP_SECRET,grant_type:'authorization_code',redirect_uri:callback(platform),code}));
   const short=s.data?.[0]??s;
   const params=new URLSearchParams({grant_type:'ig_exchange_token',client_secret:env.IG_APP_SECRET,access_token:short.access_token});
   const long=await api(ig+'/access_token?'+params);
   const me=await api(ig+'/me?fields=user_id,username',{headers:{Authorization:'Bearer '+long.access_token}});
   if(!me.user_id||typeof long.access_token!=='string'||!Number.isFinite(Number(long.expires_in)))throw new Error('Invalid Instagram response');
   return {platform,accountId:String(me.user_id),username:me.username||'Instagram account',token:long.access_token,expires:Date.now()+Number(long.expires_in)*1000};
  }
 };
}
