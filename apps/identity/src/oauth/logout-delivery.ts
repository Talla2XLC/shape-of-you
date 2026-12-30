import { importJWK, SignJWT, type JWK } from "jose";
import type { Pool } from "pg";
import type { OAuthSigningKeyRing } from "./signing-keys.js";

/** Delivers committed logout events to the configured web client only. Duplicates use the same jti. */
export function startLogoutDelivery(pool:Pool,issuer:string,resource:string,keys:OAuthSigningKeyRing) {
  const audienceUri=new URL("/api/browser-auth/callback",resource);
  const target=new URL("/api/browser-auth/backchannel-logout",resource);
  const controller=new AbortController();
  let running=false;
  async function flush(){
    if(running || target.protocol!=="https:")return;
    running=true;
    try{
      await pool.query("delete from account_logout_events where created_at < now()-interval '1 hour'");
      const events=await pool.query<{id:string;client_id:string;subject:string;sid:string}>(
        `select e.id,e.client_id,e.subject,e.sid from account_logout_events e
          join oauth_client_redirect_uris r on r.client_id=e.client_id and r.redirect_uri=$1
          order by e.created_at limit 20`,[audienceUri.href]);
      for(const event of events.rows){
        if(controller.signal.aborted) return;
        const key=await importJWK(keys.jwks[0] as JWK,"ES256");
        const logout_token=await new SignJWT({sid:event.sid,events:{"http://schemas.openid.net/event/backchannel-logout":{}}})
          .setProtectedHeader({alg:"ES256",kid:keys.activeKeyId,typ:"logout+jwt"})
          .setAudience(event.client_id).setIssuer(issuer).setSubject(event.subject).setJti(event.id)
          .setIssuedAt().setExpirationTime("2m").sign(key);
        const response=await fetch(target,{method:"POST",redirect:"error",
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(3000)]),
          headers:{"content-type":"application/json"},body:JSON.stringify({logout_token})});
        await response.body?.cancel();
        if(response.status===200)await pool.query("delete from account_logout_events where id=$1",[event.id]);
      }
    }finally{running=false;}
  }
  const timer=setInterval(()=>void flush().catch(()=>{
    if(!controller.signal.aborted)console.warn("Browser logout delivery deferred");
  }),2500);
  timer.unref();
  return ()=>{clearInterval(timer);controller.abort();};
}
