// @ts-nocheck
const enc=new TextEncoder();
const b64u=b=>{const a=new Uint8Array(b);let s='';for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
const ub64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s);return Uint8Array.from(b,c=>c.charCodeAt(0));};
const cat=(...xs)=>{const n=xs.reduce((a,x)=>a+x.length,0),o=new Uint8Array(n);let p=0;for(const x of xs){o.set(x,p);p+=x.length;}return o;};
async function hkdf(salt,ikm,info,len){const k=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,len*8));}
async function encrypt(payload,p256dh,auth){
  const uaPub=ub64(p256dh),authSecret=ub64(auth);
  const as=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const asPub=new Uint8Array(await crypto.subtle.exportKey('raw',as.publicKey));
  const uaKey=await crypto.subtle.importKey('raw',uaPub,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const ecdh=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},as.privateKey,256));
  const ikm=await hkdf(authSecret,ecdh,cat(enc.encode('WebPush: info\0'),uaPub,asPub),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const cek=await hkdf(salt,ikm,enc.encode('Content-Encoding: aes128gcm\0'),16);
  const nonce=await hkdf(salt,ikm,enc.encode('Content-Encoding: nonce\0'),12);
  const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,cat(payload,new Uint8Array([2]))));
  return cat(salt,new Uint8Array([0,0,16,0]),new Uint8Array([asPub.length]),asPub,ct);}
async function vapidAuth(endpoint,jwk,pubB64u,sub){
  const aud=new URL(endpoint).origin;const now=Math.floor(Date.now()/1000);
  const h=b64u(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'}))),p=b64u(enc.encode(JSON.stringify({aud,exp:now+12*3600,sub})));
  const k=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y,d:jwk.d,ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},k,enc.encode(h+'.'+p));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${pubB64u}`;}

// ---------------------------------------------------------------------------
// hs-push: στέλνει ειδοποίηση στο κινητό του θεραπευτή όταν ένας πελάτης
// συμπληρώσει τη φόρμα (link μίας χρήσης). Καλείται από trigger της βάσης
// (με μυστικό x-hook-secret) ή από το app για δοκιμή ({test:true} + JWT χρήστη).
import { createClient } from "npm:@supabase/supabase-js@2";
const SB = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
let CFG = null;
async function cfg() { if (!CFG) { const { data, error } = await SB.rpc("hs_push_cfg"); if (error) throw error; CFG = data; } return CFG; }

async function sendTo(userId, msg) {
  const c = await cfg();
  const { data: subs } = await SB.from("hs_push_subs").select("endpoint,p256dh,auth").eq("user_id", userId);
  let sent = 0, failed = 0;
  for (const s of subs || []) {
    try {
      const body = await encrypt(enc.encode(JSON.stringify(msg)), s.p256dh, s.auth);
      const r = await fetch(s.endpoint, { method: "POST", body, headers: {
        "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high",
        Authorization: await vapidAuth(s.endpoint, c.jwk, c.pub, c.contact) } });
      if (r.status === 404 || r.status === 410) { await SB.from("hs_push_subs").delete().eq("endpoint", s.endpoint); failed++; continue; }
      if (!r.ok) { failed++; await SB.from("hs_push_subs").update({ last_error: `${r.status} ${(await r.text()).slice(0, 200)}` }).eq("endpoint", s.endpoint); continue; }
      sent++; await SB.from("hs_push_subs").update({ last_ok: new Date().toISOString(), last_error: null }).eq("endpoint", s.endpoint);
    } catch (e) { failed++; await SB.from("hs_push_subs").update({ last_error: String(e).slice(0, 200) }).eq("endpoint", s.endpoint); }
  }
  return { devices: (subs || []).length, sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const c = await cfg();
    if (req.headers.get("x-hook-secret") === c.hook && b.token) {
      const { data: it } = await SB.from("hs_intakes").select("token,practice_id,client_id,label,created_by,is_new").eq("token", b.token).maybeSingle();
      if (!it || !it.created_by) return J({ ok: false, why: "no intake" });
      let name = it.label || "";
      if (it.client_id) {
        const { data: cl } = await SB.from("hs_records").select("data").eq("practice_id", it.practice_id).eq("kind", "clients").eq("id", it.client_id).maybeSingle();
        const d = cl?.data || {}; const n = [d.first, d.last].filter(Boolean).join(" ").trim() || d.name;
        if (n) name = n;
      }
      const r = await sendTo(it.created_by, { title: "📋 Συμπληρώθηκε το ιστορικό", body: `${name || "Ο πελάτης"} συμπλήρωσε τη φόρμα που του στείλατε.`, client: it.client_id || "", tag: "intake-" + it.token });
      return J({ ok: true, ...r });
    }
    if (b.test) {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u } = await SB.auth.getUser(jwt);
      if (!u?.user) return J({ ok: false, why: "auth" }, 401);
      const r = await sendTo(u.user.id, { title: "🔔 Healing Steps", body: "Οι ειδοποιήσεις λειτουργούν! Έτσι θα σας ενημερώνουμε όταν ένας πελάτης συμπληρώσει το ιστορικό.", tag: "test" });
      return J({ ok: true, ...r });
    }
    return J({ ok: false, why: "forbidden" }, 403);
  } catch (e) { return J({ ok: false, why: String(e) }, 500); }
});
