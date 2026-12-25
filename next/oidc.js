// OIDC adapter: identity is only sourced from library-validated ID tokens.
// Install openid-client 6.x in next/ before starting the staging app.
export async function configuredOidc({issuer,clientId,clientSecret,baseUrl}){
  const lib=await import('openid-client');
  const server=new URL(issuer),base=new URL(baseUrl);
  if(server.protocol!=='https:'||base.protocol!=='https:'||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw new Error('HTTPS origins required');
  const config=await lib.discovery(server,clientId,clientSecret);
  const redirectUri=new URL('/auth/callback',base).href;
  return {
    async start(){
      const verifier=lib.randomPKCECodeVerifier(),state=lib.randomState(),nonce=lib.randomNonce();
      const challenge=await lib.calculatePKCECodeChallenge(verifier);
      const url=lib.buildAuthorizationUrl(config,{redirect_uri:redirectUri,scope:'openid',code_challenge:challenge,code_challenge_method:'S256',state,nonce});
      return {url:url.href,checks:{verifier,state,nonce}};
    },
    async finish(callback,checks){
      const incoming=new URL(callback);
      if(incoming.origin!==base.origin||incoming.pathname!=='/auth/callback')throw new Error('Callback mismatch');
      const tokens=await lib.authorizationCodeGrant(config,incoming,{pkceCodeVerifier:checks.verifier,expectedState:checks.state,expectedNonce:checks.nonce,idTokenExpected:true});
      const claims=tokens.claims();
      if(!claims||typeof claims.iss!=='string'||typeof claims.sub!=='string'||!claims.sub)throw new Error('No verified identity');
      return {issuer:claims.iss,subject:claims.sub};
    }
  };
}
